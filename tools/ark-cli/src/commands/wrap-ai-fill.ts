import { createAiBridge } from '@ark/ai-bridge'
import type { HelpParseResult } from './wrap-help-parser.js'

export interface AiFillResult {
  inputFields: string
  outputFields: string
  flagMapping: string
  outputMapping: string
  descriptorInputs: string
  descriptorOutputs: string
}

const SECTION_LABELS = [
  'INPUT_FIELDS',
  'OUTPUT_FIELDS',
  'FLAG_MAPPING',
  'OUTPUT_MAPPING',
  'DESCRIPTOR_INPUTS',
  'DESCRIPTOR_OUTPUTS',
] as const

export function parseSections(response: string): AiFillResult {
  const result: AiFillResult = {
    inputFields: '',
    outputFields: '',
    flagMapping: '',
    outputMapping: '',
    descriptorInputs: '',
    descriptorOutputs: '',
  }

  for (let i = 0; i < SECTION_LABELS.length; i++) {
    const label = SECTION_LABELS[i]!
    const nextLabel = SECTION_LABELS[i + 1]
    const start = response.indexOf(`[${label}]`)
    if (start === -1) continue
    const contentStart = start + `[${label}]`.length
    const end = nextLabel ? response.indexOf(`[${nextLabel}]`) : response.length
    const raw = response.slice(contentStart, end === -1 ? undefined : end).trim()
    // Strip markdown code fences the AI sometimes wraps sections in
    const content = raw.replace(/^```[a-z]*\n?/m, '').replace(/\n?```$/m, '').trim()
    const key = label
      .toLowerCase()
      .replace(/_([a-z])/g, (_, c: string) => c.toUpperCase()) as keyof AiFillResult
    result[key] = content
  }

  return result
}

async function fetchSample(help: HelpParseResult): Promise<string> {
  // Try to get a real JSON sample from the CLI (dry-run or --help style)
  // We look for a --dry-run flag or just try running with --format json and no required args
  const hasDryRun = help.flags.some((f) => f.name === 'dry-run')
  const hasFormat = help.flags.some((f) => f.name === 'format')
  if (!hasDryRun && !hasFormat) return ''
  try {
    const { execa } = await import('execa')
    const args = [...help.subcommand.trim().split(/\s+/)]
    if (hasDryRun) args.push('--dry-run')
    if (hasFormat) args.push('--format', 'json')
    const result = await execa(help.binary, args, { reject: false, timeout: 8000 })
    const out = result.stdout.trim()
    if (out && out.startsWith('{')) return out.slice(0, 1000)
  } catch { /* ignore */ }
  return ''
}

export async function aiFillAdapter(help: HelpParseResult): Promise<AiFillResult> {
  const bridge = createAiBridge()
  const sample = await fetchSample(help)

  const prompt = `You are generating TypeScript adapter code for an Ark leaf CLI package.

CLI help output:
\`\`\`
${help.rawHelp}
\`\`\`
${sample ? `\nActual CLI JSON output sample:\n\`\`\`json\n${sample}\n\`\`\`\n` : ''}
The generated code slots into this template:

\`\`\`typescript
// index.ts template
const input = readInputPayload<Input>() ?? {} as Input
const baseCli = '${help.binary}'
const baseArgs = [/* subcommand args already set */]

/* FLAG_MAPPING block goes here — declare \`const cliArgs: string[] = []\` and push flags */

const result = await execa(baseCli, [...baseArgs, ...cliArgs], { reject: false })
if (result.exitCode !== 0) { process.stderr.write(result.stderr); process.exit(1) }

/* OUTPUT_MAPPING block goes here — declare \`const output: Output = ...\` then fall through to writeOutput */

writeOutput(output)
process.exit(0)
\`\`\`

Rules:
- FLAG_MAPPING: declare \`const cliArgs: string[] = []\`, push flags from \`input\`. Do NOT repeat baseArgs. Do NOT use return.
- OUTPUT_MAPPING: parse \`result.stdout\`, declare \`const output: Output\`. Do NOT use return. Do NOT call writeOutput.
- INPUT_FIELDS / OUTPUT_FIELDS: just field declarations, no interface/export keyword.
- DESCRIPTOR_INPUTS / DESCRIPTOR_OUTPUTS: YAML list items, 2-space indent per item.
- lark-cli response shape is typically \`{ ok: boolean, data: { items: [...] } }\` — normalize to flat output fields.

Generate sections labeled EXACTLY as shown. Output ONLY the sections, no prose, no outer code fences.

[INPUT_FIELDS]
[OUTPUT_FIELDS]
[FLAG_MAPPING]
[OUTPUT_MAPPING]
[DESCRIPTOR_INPUTS]
[DESCRIPTOR_OUTPUTS]`

  const { content } = await bridge.generateContent(prompt)
  return parseSections(content)
}

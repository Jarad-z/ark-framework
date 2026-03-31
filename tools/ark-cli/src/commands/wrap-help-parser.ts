import { execa } from 'execa'

export interface ParsedFlag {
  name: string
  type: 'string' | 'boolean' | 'number'
  required: boolean
  description: string
}

export interface HelpParseResult {
  binary: string
  subcommand: string
  flags: ParsedFlag[]
  rawHelp: string
}

const SKIP_FLAGS = new Set(['help', 'version'])

export function extractFlags(helpText: string): ParsedFlag[] {
  const flags: ParsedFlag[] = []
  // Match lines like:  --flag-name <value>   description
  //               or:  --flag-name string    description  (cobra/go style: type word after flag name)
  //               or:  --flag-name           description
  const lineRe = /--([a-z][a-z0-9-]*)(?:\s+<[^>]*>|\s+(?:string|int|float|number))?\s+(.+)/g
  let m: RegExpExecArray | null
  while ((m = lineRe.exec(helpText)) !== null) {
    const name = m[1]!
    if (SKIP_FLAGS.has(name)) continue
    const description = m[2]!.trim()
    // Type inference: flag has <value> or a type keyword (string/int/etc.) after flag name
    const hasValue = /\s+(?:<[^>]+>|string|int|float|number)/.test(m[0])
    const type: ParsedFlag['type'] = hasValue ? 'string' : 'boolean'
    const required = /required/i.test(description)
    flags.push({ name, type, required, description })
  }
  return flags
}

export async function parseHelp(binary: string, subcommand: string): Promise<HelpParseResult> {
  const args = [...subcommand.trim().split(/\s+/), '--help']
  const result = await execa(binary, args, { reject: false })
  const rawHelp = result.stdout.trim() || result.stderr.trim()

  if (!rawHelp) {
    throw new Error(
      `[ark wrap] Could not get help output from: ${binary} ${args.join(' ')}\n` +
      `Exit code: ${result.exitCode}`
    )
  }

  const flags = extractFlags(rawHelp)
  return { binary, subcommand, flags, rawHelp }
}

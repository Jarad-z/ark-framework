import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs'
import { join, resolve, relative } from 'node:path'
import type { ParsedFlag, HelpParseResult } from './wrap-help-parser.js'
import type { AiFillResult } from './wrap-ai-fill.js'

export interface CreatePackageOptions {
  id: string
  cli: string
  subcommand: string
  outDir: string
  monorepoRoot: string
  help: HelpParseResult
  aiFill?: AiFillResult
}

export interface AppendCommandOptions {
  cli: string
  subcommand: string
  packageDir: string
  monorepoRoot: string
  help: HelpParseResult
  aiFill?: AiFillResult
}

// ── helpers ────────────────────────────────────────────────────────────────

function toPascalCase(str: string): string {
  return str.split(/[-_+]/).filter(Boolean).map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join('')
}

function normalizeSubcommand(subcommand: string): string {
  // "calendar +agenda" → "calendar-agenda", "task +create" → "task-create"
  return subcommand.trim().replace(/\s+\+/g, '-').replace(/\s+/g, '-').replace(/\+/g, '')
}

function toInputTypeName(subcommand: string): string {
  return toPascalCase(normalizeSubcommand(subcommand)) + 'Input'
}

function toOutputTypeName(subcommand: string): string {
  return toPascalCase(normalizeSubcommand(subcommand)) + 'Output'
}

function toCamelCase(flag: string): string {
  return flag.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase())
}

function flagsToInputFields(flags: ParsedFlag[], aiFill?: AiFillResult): string {
  if (aiFill?.inputFields) return aiFill.inputFields
  if (flags.length === 0) return '  // TODO: add input fields'
  return flags
    .map((f) => {
      const optional = f.required ? '' : '?'
      const camel = toCamelCase(f.name)
      return `  ${camel}${optional}: ${f.type}  // --${f.name}: ${f.description}`
    })
    .join('\n')
}

function flagsToOutputFields(aiFill?: AiFillResult): string {
  if (aiFill?.outputFields) return aiFill.outputFields
  return '  // TODO: add output fields based on actual CLI JSON output'
}

function flagsToArgsComment(flags: ParsedFlag[], aiFill?: AiFillResult): string {
  if (aiFill?.flagMapping) return aiFill.flagMapping
  if (flags.length === 0) return "  const cliArgs: string[] = []\n  // TODO: map input fields to CLI args"
  const lines = flags.map((f) => {
    const camel = toCamelCase(f.name)
    if (f.type === 'boolean') {
      return `  if (input.${camel}) cliArgs.push('--${f.name}')`
    }
    return `  if (input.${camel}) cliArgs.push('--${f.name}', input.${camel})`
  })
  return `  const cliArgs: string[] = []\n${lines.join('\n')}`
}

function buildOutputMapping(aiFill?: AiFillResult, outputType?: string): string {
  if (aiFill?.outputMapping) {
    // Replace generic 'Output' type placeholder with the actual generated type name
    return outputType ? aiFill.outputMapping.replace(/\bOutput\b/g, outputType) : aiFill.outputMapping
  }
  return `  // TODO: parse result.stdout and return Output\n  const output = JSON.parse(result.stdout) as ${outputType ?? 'Output'}`
}

function descriptorInputsBlock(flags: ParsedFlag[], aiFill?: AiFillResult): string {
  if (aiFill?.descriptorInputs) return aiFill.descriptorInputs
  if (flags.length === 0) return '  [] # TODO: add inputs'
  const items = flags.map((f) => {
    const camel = toCamelCase(f.name)
    return `  - id: ${camel}\n    type: ${f.type}\n    required: ${f.required}\n    description: "${f.description}"`
  })
  return items.join('\n')
}

function descriptorOutputsBlock(aiFill?: AiFillResult): string {
  if (aiFill?.descriptorOutputs) return aiFill.descriptorOutputs
  return '  [] # TODO: add outputs'
}

// ── create mode ────────────────────────────────────────────────────────────

export function createPackage(opts: CreatePackageOptions): void {
  const { id, cli, subcommand, outDir, monorepoRoot, help, aiFill } = opts
  const absOut = resolve(monorepoRoot, outDir)

  if (existsSync(absOut)) {
    process.stderr.write(`[ark wrap] Directory already exists: ${absOut}\nAborting.\n`)
    process.exit(1)
  }

  const shortName = (id.includes('/') ? id.split('/').pop() ?? id : id).replace(/^cli-/, '')
  const displayName = shortName.split('-').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ')
  const cmdArgs = subcommand.trim().split(/\s+/)
  const inputType = toInputTypeName(subcommand)
  const outputType = toOutputTypeName(subcommand)
  const cmdName = normalizeSubcommand(subcommand)
  const now = new Date().toISOString()

  const packageJson = {
    name: id, version: '0.1.0', type: 'module',
    description: `Ark adapter for the ${cli} CLI`,
    main: 'dist/index.js',
    scripts: { build: 'tsc', test: 'vitest run' },
    dependencies: { '@ark/core': 'workspace:*', execa: '^9.0.0' },
    devDependencies: { typescript: '^5.0.0', vitest: '^2.0.0' },
  }

  const tsconfigExtendsPath = relative(absOut, resolve(monorepoRoot, 'tsconfig.base.json')).replace(/\\/g, '/')
  const tsconfig = {
    extends: tsconfigExtendsPath,
    compilerOptions: { outDir: 'dist', rootDir: 'src', exactOptionalPropertyTypes: false },
    include: ['src'],
  }

  const typesTs = `// Input and output types for ${displayName} — ${subcommand}

export interface ${inputType} {
${flagsToInputFields(help.flags, aiFill)}
}

export interface ${outputType} {
${flagsToOutputFields(aiFill)}
}
`

  const indexTs = `#!/usr/bin/env node
import { readInputPayload, writeOutput } from '@ark/core'
import { execa } from 'execa'
import type { ${inputType}, ${outputType} } from './types.js'

const command = process.argv[2] ?? '${cmdName}'

switch (command) {
  case '${cmdName}': {
    const input = readInputPayload<${inputType}>() ?? {} as ${inputType}
    const baseCli = '${cli}'
    const baseArgs = [${cmdArgs.map((a) => `'${a}'`).join(', ')}]
    ${flagsToArgsComment(help.flags, aiFill).replace(/\n/g, '\n    ')}
    const result = await execa(baseCli, [...baseArgs, ...cliArgs], { reject: false })
    if (result.exitCode !== 0) { process.stderr.write(\`[ark:${shortName}] Error: \${result.stderr}\\n\`); process.exit(1) }
    ${buildOutputMapping(aiFill, outputType).replace(/\n/g, '\n    ')}
    writeOutput(output)
    process.exit(0)
  }
  default:
    process.stderr.write(\`[ark:${shortName}] Unknown command: \${command}\\n\`)
    process.exit(1)
}
`

  const descriptorYaml = `apiVersion: ark/v1
kind: CliDescriptor

functional:
  id: "${id}"
  version: "0.1.0"
  displayName: "${displayName}"
  description: "Wraps the ${cli} CLI (${subcommand}) for use in Ark pipelines."
  entrypoint: "dist/index.js"
  modes: [manual, auto]

  inputs:
${descriptorInputsBlock(help.flags, aiFill)}

  outputs:
${descriptorOutputsBlock(aiFill)}

  commands:
    - name: ${cmdName}
      description: "Run ${subcommand}"
      options: []

  env: []

lineage:
  kind: leaf
  createdAt: "${now}"
`

  mkdirSync(join(absOut, 'src'), { recursive: true })
  writeFileSync(join(absOut, 'package.json'), JSON.stringify(packageJson, null, 2) + '\n')
  writeFileSync(join(absOut, 'tsconfig.json'), JSON.stringify(tsconfig, null, 2) + '\n')
  writeFileSync(join(absOut, 'src', 'types.ts'), typesTs)
  writeFileSync(join(absOut, 'src', 'index.ts'), indexTs)
  writeFileSync(join(absOut, 'ark-descriptor.yaml'), descriptorYaml)

  process.stdout.write(`\n[ark wrap] Created adapter package at: ${absOut}\n\n`)
  printNextSteps(id, aiFill != null)
}

// ── append mode ────────────────────────────────────────────────────────────

export function appendCommand(opts: AppendCommandOptions): void {
  const { cli, subcommand, packageDir, monorepoRoot, help, aiFill } = opts
  const absDir = resolve(monorepoRoot, packageDir)

  if (!existsSync(absDir)) {
    process.stderr.write(`[ark wrap] Package directory not found: ${absDir}\n`)
    process.exit(1)
  }

  const inputType = toInputTypeName(subcommand)
  const outputType = toOutputTypeName(subcommand)
  const cmdArgs = subcommand.trim().split(/\s+/)
  const cmdName = normalizeSubcommand(subcommand)

  // 1. Append to types.ts
  const typesPath = join(absDir, 'src', 'types.ts')
  const typesContent = readFileSync(typesPath, 'utf8')
  const newTypes = `\n// --- ${subcommand} ---\n\nexport interface ${inputType} {\n${flagsToInputFields(help.flags, aiFill)}\n}\n\nexport interface ${outputType} {\n${flagsToOutputFields(aiFill)}\n}\n`
  writeFileSync(typesPath, typesContent + newTypes)

  // 2. Patch index.ts — insert import after last import, insert case before default
  const indexPath = join(absDir, 'src', 'index.ts')
  let indexContent = readFileSync(indexPath, 'utf8')

  // Find insertion point for import (after last import line)
  const importLines = [...indexContent.matchAll(/^import .+$/gm)]
  if (importLines.length > 0) {
    const lastImport = importLines[importLines.length - 1]!
    const insertPos = (lastImport.index ?? 0) + lastImport[0].length
    const newImport = `\nimport type { ${inputType}, ${outputType} } from './types.js'`
    indexContent = indexContent.slice(0, insertPos) + newImport + indexContent.slice(insertPos)
  }

  // Insert new case before `default:`
  const caseBlock = `
    case '${cmdName}': {
      const input = readInputPayload<${inputType}>() ?? {} as ${inputType}
      const baseCli = '${cli}'
      const baseArgs = [${cmdArgs.map((a) => `'${a}'`).join(', ')}]
      ${flagsToArgsComment(help.flags, aiFill).replace(/\n/g, '\n      ')}
      const result = await execa(baseCli, [...baseArgs, ...cliArgs], { reject: false })
      if (result.exitCode !== 0) { process.stderr.write(result.stderr); process.exit(1) }
      ${buildOutputMapping(aiFill, outputType).replace(/\n/g, '\n      ')}
      writeOutput(output)
      process.exit(0)
    }\n`
  indexContent = indexContent.replace(/(\s+default:)/, caseBlock + '$1')
  writeFileSync(indexPath, indexContent)

  // 3. Append to ark-descriptor.yaml
  const descPath = join(absDir, 'ark-descriptor.yaml')
  const descContent = readFileSync(descPath, 'utf8')
  const newCmd = `    - name: ${cmdName}\n      description: "Run ${subcommand}"\n      options: []\n`
  // Insert after the commands block, or append
  const patchedDesc = descContent.replace(/(  commands:\n(?:    -.+\n(?:      .+\n)*)*)/,
    (match) => match + newCmd)
  if (patchedDesc === descContent) {
    process.stderr.write(`[ark wrap] Warning: could not find commands block in ${descPath}, appending\n`)
    writeFileSync(descPath, descContent + '\n' + newCmd)
  } else {
    writeFileSync(descPath, patchedDesc)
  }

  process.stdout.write(`\n[ark wrap] Appended command '${cmdName}' to: ${absDir}\n\n`)
  printNextSteps(cmdName, aiFill != null)
}

function printNextSteps(id: string, wasAiFilled: boolean): void {
  if (wasAiFilled) {
    process.stdout.write(`Next steps:\n`)
    process.stdout.write(`  1. Verify AI-generated field names match actual CLI JSON output\n`)
    process.stdout.write(`  2. pnpm --filter ${id} build\n\n`)
  } else {
    process.stdout.write(`Next steps:\n`)
    process.stdout.write(`  1. Fill in TODO sections in src/types.ts and src/index.ts\n`)
    process.stdout.write(`  2. pnpm --filter ${id} build\n\n`)
  }
}

#!/usr/bin/env node
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { PipelineRunner } from '@ark/runtime'
import { listClis } from './commands/list.js'
import { describeCli } from './commands/describe.js'
import { validateCli } from './commands/validate.js'
import { showLineage } from './commands/lineage.js'

const __dirname = fileURLToPath(new URL('.', import.meta.url))
const MONOREPO_ROOT = join(__dirname, '..', '..', '..')

const [, , command, ...rest] = process.argv

function usage(): void {
  process.stdout.write(`
ark — CLI composition framework

USAGE
  ark <command> [options]

COMMANDS
  list                          List all Ark CLIs in this monorepo
  describe <id>                 Show full descriptor for a CLI
  validate <id>                 Validate descriptor and wiring plan
  lineage  <id>                 Show parent composition tree
  run      <id> [flags...]      Run a composed CLI pipeline
  ark wrap --cli <bin> --cmd "<sub>" --out <dir> --id <pkg>   Create adapter package
  ark wrap --cli <bin> --cmd "<sub>" --add-to <dir>           Append command to package
  ark wrap ... --ai                                           Enable AI-assisted fill

EXAMPLES
  ark list
  ark describe @ark/cli-weather-report
  ark validate @ark/cli-weather-report
  ark lineage  @ark/cli-weather-report
  ark run @ark/cli-weather-report --city Shanghai
  ark run @ark/cli-weather-report --auto
  ark run @ark/cli-weather-report --city Beijing --dry-run
  ark wrap --cli feishu --cmd "message send" --id "@my-org/cli-feishu-adapter" --out packages/cli-feishu-adapter
`)
}

async function main(): Promise<void> {
  switch (command) {
    case 'list':
      listClis(MONOREPO_ROOT)
      break

    case 'describe': {
      const id = rest[0]
      if (!id) { process.stderr.write('Usage: ark describe <id>\n'); process.exit(1) }
      describeCli(id, MONOREPO_ROOT)
      break
    }

    case 'validate': {
      const id = rest[0]
      if (!id) { process.stderr.write('Usage: ark validate <id>\n'); process.exit(1) }
      process.stdout.write(`\nValidating ${id}...\n`)
      validateCli(id, MONOREPO_ROOT)
      break
    }

    case 'lineage': {
      const id = rest[0]
      if (!id) { process.stderr.write('Usage: ark lineage <id>\n'); process.exit(1) }
      showLineage(id, MONOREPO_ROOT)
      break
    }

    case 'run': {
      const id = rest[0]
      if (!id) { process.stderr.write('Usage: ark run <id> [flags...]\n'); process.exit(1) }

      const name = id.includes('/') ? id.split('/').slice(1).join('/') : id
      const wiringPath = join(MONOREPO_ROOT, 'packages', name, 'ark-wiring.yaml')

      const runner = new PipelineRunner({
        wiringPath,
        composedCliId: id,
        monorepoRoot: MONOREPO_ROOT,
      })

      const result = await runner.run(rest.slice(1))
      if (!result.success) process.exit(1)
      break
    }

    case 'wrap': {
      const wrapFlags: Record<string, string> = {}
      let hasAi = false
      for (let i = 0; i < rest.length; i++) {
        const key = rest[i]!
        if (key === '--ai') { hasAi = true; continue }
        const val = rest[i + 1]
        if (key.startsWith('--') && val && !val.startsWith('--')) {
          wrapFlags[key.slice(2)] = val
          i++
        }
      }

      const { cli: wrapCli, cmd, id, out } = wrapFlags
      const addTo = wrapFlags['add-to']

      if (!wrapCli || !cmd) {
        process.stderr.write('Usage: ark wrap --cli <binary> --cmd "<subcommand>" (--out <dir> --id <pkg> | --add-to <dir>) [--ai]\n')
        process.exit(1)
      }
      if (out && addTo) {
        process.stderr.write('[ark wrap] --out and --add-to are mutually exclusive\n')
        process.exit(1)
      }
      if (out && !id) {
        process.stderr.write('[ark wrap] --id is required when using --out\n')
        process.exit(1)
      }
      if (!out && !addTo) {
        process.stderr.write('[ark wrap] Provide either --out <dir> (create) or --add-to <dir> (append)\n')
        process.exit(1)
      }
      if (hasAi && !process.env['ANTHROPIC_API_KEY']) {
        process.stderr.write('[ark wrap] --ai requires ANTHROPIC_API_KEY environment variable\n')
        process.exit(1)
      }

      const { parseHelp } = await import('./commands/wrap-help-parser.js')
      const { createPackage, appendCommand } = await import('./commands/wrap.js')

      process.stdout.write(`[ark wrap] Fetching help: ${wrapCli} ${cmd} --help\n`)
      const helpResult = await parseHelp(wrapCli, cmd)
      process.stdout.write(`[ark wrap] Found ${helpResult.flags.length} flags\n`)

      let aiFill: import('./commands/wrap-ai-fill.js').AiFillResult | undefined
      if (hasAi) {
        process.stdout.write('[ark wrap] Running AI fill...\n')
        const { aiFillAdapter } = await import('./commands/wrap-ai-fill.js')
        aiFill = await aiFillAdapter(helpResult)
        process.stdout.write('[ark wrap] AI fill complete\n')
      }

      if (out) {
        createPackage({ id: id!, cli: wrapCli, subcommand: cmd, outDir: out, monorepoRoot: MONOREPO_ROOT, help: helpResult, ...(aiFill ? { aiFill } : {}) })
      } else {
        appendCommand({ cli: wrapCli, subcommand: cmd, packageDir: addTo!, monorepoRoot: MONOREPO_ROOT, help: helpResult, ...(aiFill ? { aiFill } : {}) })
      }
      break
    }

    default:
      usage()
  }
}

main().catch((err) => {
  process.stderr.write(`ark: ${String(err)}\n`)
  process.exit(1)
})

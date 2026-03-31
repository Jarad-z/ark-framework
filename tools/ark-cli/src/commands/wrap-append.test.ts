import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdirSync, writeFileSync, readFileSync, rmSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { dirname } from 'node:path'
import { appendCommand } from './wrap.js'
import type { HelpParseResult } from './wrap-help-parser.js'

const __dirname = dirname(fileURLToPath(import.meta.url))
const TMP = join(__dirname, '__tmp_wrap_test__')

const FIXTURE_TYPES = `export interface CalendarInput {
  date?: string
}

export interface CalendarOutput {
  events: string[]
}
`

const FIXTURE_INDEX = `#!/usr/bin/env node
import { readInputPayload, writeOutput } from '@ark/core'
import type { CalendarInput, CalendarOutput } from './types.js'

const input = readInputPayload<CalendarInput>() ?? {} as CalendarInput

switch (process.argv[2]) {
  case 'calendar': {
    writeOutput({ events: [] } as CalendarOutput)
    process.exit(0)
  }
  default:
    process.exit(1)
}
`

const FIXTURE_DESCRIPTOR = `apiVersion: ark/v1
kind: CliDescriptor
functional:
  id: "@test/cli-test"
  commands:
    - name: calendar
      description: "Run calendar"
      options: []
`

beforeEach(() => {
  mkdirSync(join(TMP, 'src'), { recursive: true })
  writeFileSync(join(TMP, 'src', 'types.ts'), FIXTURE_TYPES)
  writeFileSync(join(TMP, 'src', 'index.ts'), FIXTURE_INDEX)
  writeFileSync(join(TMP, 'ark-descriptor.yaml'), FIXTURE_DESCRIPTOR)
})

afterEach(() => {
  if (existsSync(TMP)) rmSync(TMP, { recursive: true })
})

describe('appendCommand', () => {
  it('appends new interfaces to types.ts', () => {
    const help: HelpParseResult = {
      binary: 'test', subcommand: 'task list',
      flags: [{ name: 'page-size', type: 'string', required: false, description: 'Page size' }],
      rawHelp: '',
    }
    appendCommand({ cli: 'test', subcommand: 'task list', packageDir: TMP, monorepoRoot: TMP, help })
    const types = readFileSync(join(TMP, 'src', 'types.ts'), 'utf8')
    expect(types).toContain('interface TaskListInput')
    expect(types).toContain('interface TaskListOutput')
    expect(types).toContain('pageSize?')
  })

  it('appends new case to index.ts switch', () => {
    const help: HelpParseResult = {
      binary: 'test', subcommand: 'task list',
      flags: [],
      rawHelp: '',
    }
    appendCommand({ cli: 'test', subcommand: 'task list', packageDir: TMP, monorepoRoot: TMP, help })
    const index = readFileSync(join(TMP, 'src', 'index.ts'), 'utf8')
    expect(index).toContain("case 'task-list'")
  })

  it('appends new command to ark-descriptor.yaml', () => {
    const help: HelpParseResult = {
      binary: 'test', subcommand: 'task list',
      flags: [],
      rawHelp: '',
    }
    appendCommand({ cli: 'test', subcommand: 'task list', packageDir: TMP, monorepoRoot: TMP, help })
    const desc = readFileSync(join(TMP, 'ark-descriptor.yaml'), 'utf8')
    expect(desc).toContain('name: task-list')
  })
})

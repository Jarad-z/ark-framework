import { describe, it, expect } from 'vitest'
import { extractFlags } from './wrap-help-parser.js'

describe('extractFlags', () => {
  it('parses string flag with angle bracket value', () => {
    const help = `
  --chat-id <value>   The chat ID to use
  --page-size <n>     Number of results
`
    const flags = extractFlags(help)
    expect(flags).toEqual([
      { name: 'chat-id', type: 'string', required: false, description: 'The chat ID to use' },
      { name: 'page-size', type: 'string', required: false, description: 'Number of results' },
    ])
  })

  it('parses boolean flag (no value placeholder)', () => {
    const help = `  --verbose   Enable verbose output\n`
    const flags = extractFlags(help)
    expect(flags).toEqual([
      { name: 'verbose', type: 'boolean', required: false, description: 'Enable verbose output' },
    ])
  })

  it('marks flag required when description says "required"', () => {
    const help = `  --token <value>   Auth token (required)\n`
    const flags = extractFlags(help)
    expect(flags[0]?.required).toBe(true)
  })

  it('returns empty array when no flags found', () => {
    expect(extractFlags('Usage: foo bar\n  No flags here.')).toEqual([])
  })

  it('ignores --help and --version flags', () => {
    const help = `  --help     Show help\n  --version  Show version\n  --token <value>  Auth token\n`
    const flags = extractFlags(help)
    expect(flags).toHaveLength(1)
    expect(flags[0]?.name).toBe('token')
  })
})

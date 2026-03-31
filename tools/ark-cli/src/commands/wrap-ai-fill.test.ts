import { describe, it, expect } from 'vitest'
import { parseSections } from './wrap-ai-fill.js'

describe('parseSections', () => {
  it('extracts all six sections from labelled AI response', () => {
    const response = `
[INPUT_FIELDS]
  chatId: string
  pageSize?: string

[OUTPUT_FIELDS]
  messages: Array<{ id: string; content: string }>

[FLAG_MAPPING]
  const cliArgs = ['--chat-id', input.chatId]
  if (input.pageSize) cliArgs.push('--page-size', input.pageSize)

[OUTPUT_MAPPING]
  const raw = JSON.parse(result.stdout)
  return { messages: raw.data?.items ?? [] }

[DESCRIPTOR_INPUTS]
  - id: chatId
    type: string
    required: true

[DESCRIPTOR_OUTPUTS]
  - id: messages
    type: array
`
    const sections = parseSections(response)
    expect(sections.inputFields).toContain('chatId: string')
    expect(sections.outputFields).toContain('messages:')
    expect(sections.flagMapping).toContain('--chat-id')
    expect(sections.outputMapping).toContain('JSON.parse')
    expect(sections.descriptorInputs).toContain('id: chatId')
    expect(sections.descriptorOutputs).toContain('id: messages')
  })

  it('returns empty string for missing sections', () => {
    const sections = parseSections('[INPUT_FIELDS]\n  foo: string\n')
    expect(sections.outputFields).toBe('')
    expect(sections.flagMapping).toBe('')
  })
})

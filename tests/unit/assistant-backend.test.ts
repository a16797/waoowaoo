import { describe, expect, it } from 'vitest'
import {
  ASSISTANT_BACKENDS,
  DEFAULT_ASSISTANT_BACKEND,
  isAssistantBackend,
  readAssistantBackend,
} from '@/lib/assistant-backend'

describe('Assistant backend preference', () => {
  it('exposes only the supported backends and defaults to gateway', () => {
    expect(ASSISTANT_BACKENDS).toEqual(['gateway', 'chatgpt'])
    expect(DEFAULT_ASSISTANT_BACKEND).toBe('gateway')
    expect(readAssistantBackend(undefined)).toBe('gateway')
    expect(readAssistantBackend('legacy')).toBe('gateway')
  })

  it('accepts only gateway or ChatGPT subscription mode', () => {
    expect(isAssistantBackend('gateway')).toBe(true)
    expect(isAssistantBackend('chatgpt')).toBe(true)
    expect(isAssistantBackend('openrouter')).toBe(false)
    expect(isAssistantBackend(null)).toBe(false)
  })
})

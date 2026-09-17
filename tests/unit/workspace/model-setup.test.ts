import { describe, expect, it } from 'vitest'
import {
  hasConfiguredAssistantModel,
  readAssistantBackendFromPayload,
  shouldGuideToModelSetup,
} from '@/lib/workspace/model-setup'

describe('workspace assistant model setup gate', () => {
  it('does not require a gateway model when ChatGPT subscription mode is selected', () => {
    const payload = { preference: { assistantBackend: 'chatgpt', assistantModel: null } }

    expect(readAssistantBackendFromPayload(payload)).toBe('chatgpt')
    expect(hasConfiguredAssistantModel(payload)).toBe(false)
    expect(shouldGuideToModelSetup(payload)).toBe(false)
  })

  it('still requires the gateway Assistant model when the backend is not ChatGPT', () => {
    expect(shouldGuideToModelSetup({ preference: { assistantBackend: 'gateway' } })).toBe(true)
    expect(shouldGuideToModelSetup({ preference: { assistantBackend: 'gateway', assistantModel: 'openrouter::model' } })).toBe(false)
  })

  it('does not treat ChatGPT mode as a media-provider configuration', () => {
    expect(hasConfiguredAssistantModel({ preference: { assistantBackend: 'chatgpt' } })).toBe(false)
  })
})

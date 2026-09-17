import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { RuntimeAccountReadResponse, RuntimeModel, RuntimeModelListResponse } from '@/lib/codex-runtime/runtime-adapter'
import type { ProjectProductionContext } from '@/lib/project-production-context'

const mocks = vi.hoisted(() => ({
  readAssistantBackendForUser: vi.fn(),
  readChatGPTModelPreferenceForUser: vi.fn(),
  readProjectProductionContext: vi.fn(),
}))

vi.mock('@/lib/assistant-backend-server', () => ({
  readAssistantBackendForUser: mocks.readAssistantBackendForUser,
}))
vi.mock('@/lib/chatgpt-subscription/model-preference', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/chatgpt-subscription/model-preference')>()
  return {
    ...actual,
    readChatGPTModelPreferenceForUser: mocks.readChatGPTModelPreferenceForUser,
  }
})
vi.mock('@/lib/project-production-context', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/project-production-context')>()
  return { ...actual, readProjectProductionContext: mocks.readProjectProductionContext }
})

import {
  resolveAssistantRuntimeModelConfiguration,
  type AssistantRuntimeAccess,
} from '@/lib/assistant-runtime/runtime-access'

const projectProductionContext = {
  schemaVersion: 8,
  version: 'project-version',
  fixedParameters: {},
  project: {
    projectId: 'project-a',
    name: 'Test project',
    description: null,
    videoRatio: null,
    videoResolution: '1080p',
    imageResolution: '1024',
  },
  productionCapabilities: {
    image: [],
    video: { aspectRatio: null, models: [] },
    music: [],
    voice: [],
  },
} satisfies ProjectProductionContext

function model(overrides: Partial<RuntimeModel> = {}): RuntimeModel {
  return {
    id: 'default-id',
    model: 'gpt-default',
    upgrade: null,
    upgradeInfo: null,
    availabilityNux: null,
    displayName: 'GPT Default',
    description: 'test',
    hidden: false,
    supportedReasoningEfforts: [{ reasoningEffort: 'high', description: 'High' }],
    defaultReasoningEffort: 'high',
    inputModalities: ['text'],
    supportsPersonality: true,
    additionalSpeedTiers: [],
    serviceTiers: [],
    defaultServiceTier: null,
    isDefault: true,
    ...overrides,
  }
}

function access(credentialScope: AssistantRuntimeAccess['credentialScope']): AssistantRuntimeAccess {
  return {
    environment: { WAO_MCP_RUNTIME_BEARER_TOKEN: 'token' },
    bearerToken: 'token',
    ownerToken: 'owner',
    expiresAtMs: Date.now() + 60_000,
    credentialScope,
  }
}

function runtime(input: {
  readonly account?: RuntimeAccountReadResponse
  readonly models?: RuntimeModelListResponse
}) {
  return {
    readAccount: vi.fn().mockResolvedValue(input.account ?? {
      account: { type: 'chatgpt', email: 'tester@example.com', planType: 'plus' },
      requiresOpenAiAuth: false,
    }),
    listModels: vi.fn().mockResolvedValue(input.models ?? {
      data: [model()],
      nextCursor: null,
    }),
  }
}

beforeEach(() => {
  mocks.readAssistantBackendForUser.mockReset()
  mocks.readChatGPTModelPreferenceForUser.mockReset().mockResolvedValue({
    model: null,
    reasoningEffort: null,
  })
  mocks.readProjectProductionContext.mockReset().mockResolvedValue(projectProductionContext)
  process.env.CODEX_RUNTIME_DRIVER = 'docker'
  process.env.CODEX_RUNTIME_WAO_BASE_URL = 'http://wao.test'
})

describe('ChatGPT subscription runtime access', () => {
  it('uses the official visible default model and its default effort without gateway config', async () => {
    mocks.readAssistantBackendForUser.mockResolvedValue('chatgpt')
    const fakeRuntime = runtime({
      models: {
        data: [
          model({ id: 'hidden-default', model: 'hidden', hidden: true, isDefault: true }),
          model({ id: 'official-default', model: 'gpt-official', defaultReasoningEffort: 'high', isDefault: true }),
          model({ id: 'other', model: 'gpt-other', isDefault: false }),
        ],
        nextCursor: null,
      },
    })

    const result = await resolveAssistantRuntimeModelConfiguration({
      scope: { userId: 'user-1', projectId: 'project-a' },
      access: access('user'),
      runtime: fakeRuntime,
    })

    expect(result.modelKey).toBe('gpt-official')
    expect(result.runtimeModel).toBe('gpt-official')
    expect(result.reasoningEffort).toBe('high')
    expect(result.thread.start).not.toHaveProperty('modelProvider')
    expect(result.thread.start.config).not.toHaveProperty('model_providers')
    expect(result.thread.start.config).toMatchObject({
      mcp_servers: { wao: { required: true } },
      features: { image_generation: false },
    })
  })

  it('uses the saved visible model and supported reasoning effort', async () => {
    mocks.readAssistantBackendForUser.mockResolvedValue('chatgpt')
    mocks.readChatGPTModelPreferenceForUser.mockResolvedValue({
      model: 'gpt-other',
      reasoningEffort: 'low',
    })
    const fakeRuntime = runtime({
      models: {
        data: [
          model({ model: 'gpt-default', isDefault: true }),
          model({
            id: 'other',
            model: 'gpt-other',
            isDefault: false,
            supportedReasoningEfforts: [
              { reasoningEffort: 'low', description: 'Low' },
              { reasoningEffort: 'high', description: 'High' },
            ],
            defaultReasoningEffort: 'high',
          }),
        ],
        nextCursor: null,
      },
    })

    const result = await resolveAssistantRuntimeModelConfiguration({
      scope: { userId: 'user-1', projectId: 'project-a' },
      access: access('user'),
      runtime: fakeRuntime,
    })

    expect(result.runtimeModel).toBe('gpt-other')
    expect(result.reasoningEffort).toBe('low')
    expect(result.thread.start.model).toBe('gpt-other')
    expect(result.thread.resume?.model).toBe('gpt-other')
  })

  it('fails closed when ChatGPT has no official default model', async () => {
    mocks.readAssistantBackendForUser.mockResolvedValue('chatgpt')
    const fakeRuntime = runtime({ models: {
      data: [model({ isDefault: false })],
      nextCursor: null,
    } })

    await expect(resolveAssistantRuntimeModelConfiguration({
      scope: { userId: 'user-1', projectId: 'project-a' },
      access: access('user'),
      runtime: fakeRuntime,
    })).rejects.toThrow('CHATGPT_SUBSCRIPTION_MODEL_UNAVAILABLE')
  })

  it('rejects stale credential scope instead of mixing subscription and gateway homes', async () => {
    mocks.readAssistantBackendForUser.mockResolvedValue('chatgpt')
    await expect(resolveAssistantRuntimeModelConfiguration({
      scope: { userId: 'user-1', projectId: 'project-a' },
      access: access('project'),
      runtime: runtime({}),
    })).rejects.toThrow('CHATGPT_SUBSCRIPTION_CREDENTIAL_SCOPE_MISMATCH')

    mocks.readAssistantBackendForUser.mockResolvedValue('gateway')
    await expect(resolveAssistantRuntimeModelConfiguration({
      scope: { userId: 'user-1', projectId: 'project-a' },
      access: access('user'),
      runtime: runtime({}),
    })).rejects.toThrow('ASSISTANT_RUNTIME_CREDENTIAL_SCOPE_MISMATCH')
  })
})

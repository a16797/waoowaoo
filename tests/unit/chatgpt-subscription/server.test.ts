import { afterEach, describe, expect, it, vi } from 'vitest'
import type {
  RuntimeAccount,
  RuntimeAccountReadResponse,
  RuntimeEvent,
  RuntimeModelListResponse,
  RuntimeAdapter,
  RuntimeEventListener,
} from '@/lib/codex-runtime/runtime-adapter'
import type { RuntimeContainerHandle } from '@/lib/codex-runtime/runtime-container'
import {
  ChatGPTSubscriptionService,
  type ChatGPTSubscriptionRuntime,
} from '@/lib/chatgpt-subscription/server'

type FakeRuntime = {
  readonly runtime: RuntimeAdapter
  readonly handle: ChatGPTSubscriptionRuntime
  readonly emit: (event: RuntimeEvent) => void
  readonly account: RuntimeAccount | null
  readonly readAccount: TestSpy
  readonly startAccountLogin: TestSpy
  readonly cancelAccountLogin: TestSpy
  readonly logoutAccount: TestSpy
  readonly listModels: TestSpy
  readonly stop: TestSpy
  readonly release: TestSpy
}

type TestSpy = ReturnType<typeof vi.fn> & ((...args: readonly unknown[]) => unknown)

const DEFAULT_ACCOUNT: RuntimeAccount = {
  type: 'chatgpt',
  email: 'person@example.com',
  planType: 'plus',
}

const DEFAULT_MODELS: RuntimeModelListResponse = {
  data: [{
    id: 'model-1',
    model: 'gpt-5',
    upgrade: null,
    upgradeInfo: null,
    availabilityNux: null,
    displayName: 'GPT-5',
    description: 'test model',
    hidden: false,
    supportedReasoningEfforts: [{ reasoningEffort: 'medium', description: 'Balanced' }],
    defaultReasoningEffort: 'medium',
    inputModalities: ['text'],
    supportsPersonality: false,
    additionalSpeedTiers: [],
    serviceTiers: [],
    defaultServiceTier: null,
    isDefault: true,
  }],
  nextCursor: null,
}

function createFakeRuntime(options: {
  readonly userId: string
  readonly loginId?: string
  readonly account?: RuntimeAccount | null
  readonly emitDuringStart?: RuntimeEvent
}): FakeRuntime {
  const listeners = new Set<RuntimeEventListener>()
  const account = options.account === undefined ? null : options.account
  const loginId = options.loginId ?? `login-${options.userId}`
  const readAccount = vi.fn(async (params: { readonly refreshToken?: boolean } = {}): Promise<RuntimeAccountReadResponse> => ({
    account: params.refreshToken ? DEFAULT_ACCOUNT : account,
    requiresOpenAiAuth: false,
  })) as unknown as TestSpy
  const startAccountLogin = vi.fn(async () => {
    if (options.emitDuringStart) {
      for (const listener of [...listeners]) listener(options.emitDuringStart)
    }
    return {
      type: 'chatgptDeviceCode' as const,
      loginId,
      verificationUrl: 'https://auth.openai.com/codex/device',
      userCode: `CODE-${options.userId}`,
    }
  }) as unknown as TestSpy
  const cancelAccountLogin = vi.fn(async () => ({ status: 'canceled' as const })) as unknown as TestSpy
  const logoutAccount = vi.fn(async () => undefined) as unknown as TestSpy
  const listModels = vi.fn(async () => DEFAULT_MODELS) as unknown as TestSpy
  const runtime = {
    closed: false,
    initialize: vi.fn(async () => ({
      userAgent: 'test',
      codexHome: '/test/codex-home',
      platformFamily: 'test',
      platformOs: 'test',
      raw: {},
    })),
    readAccount,
    startAccountLogin,
    cancelAccountLogin,
    logoutAccount,
    listModels,
    subscribe: vi.fn((listener: RuntimeEventListener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    }),
  } as unknown as RuntimeAdapter
  const stop = vi.fn(async () => undefined) as unknown as TestSpy
  const release = vi.fn(async () => undefined) as unknown as TestSpy
  const container = {
    runtime,
    runtimeWorkspaceDirectory: '/workspace',
    identity: `container-${options.userId}`,
    stop,
  } as unknown as RuntimeContainerHandle
  const handle = {
    userId: options.userId,
    scope: { userId: options.userId, projectId: 'chatgpt-subscription-login' },
    ownership: {
      ownerToken: `owner-${options.userId}`,
      lost: new Promise<void>(() => undefined),
      assertCurrent: vi.fn(async () => undefined),
      release,
    },
    materialization: {
      hostWorkspaceDirectory: `C:/test/${options.userId}/workspace`,
      hostCodexHomeDirectory: `C:/test/${options.userId}/codex-home`,
    },
    container,
  } as unknown as ChatGPTSubscriptionRuntime
  return {
    runtime,
    handle,
    account,
    readAccount,
    startAccountLogin,
    cancelAccountLogin,
    logoutAccount,
    listModels,
    stop,
    release,
    emit: (event) => {
      for (const listener of [...listeners]) listener(event)
    },
  }
}

function createService(options: {
  readonly runtimes: Map<string, FakeRuntime>
  readonly backend?: Map<string, 'gateway' | 'chatgpt'>
  readonly preferences?: Map<string, { model: string | null; reasoningEffort: string | null }>
  readonly openRuntime?: (userId: string) => Promise<ChatGPTSubscriptionRuntime>
}) {
  const backend = options.backend ?? new Map<string, 'gateway' | 'chatgpt'>()
  const preferences = options.preferences ?? new Map()
  const opened = vi.fn(async (userId: string) => {
    if (options.openRuntime) return await options.openRuntime(userId)
    const fake = options.runtimes.get(userId)
    if (!fake) throw new Error(`missing runtime for ${userId}`)
    return fake.handle
  })
  const closed = vi.fn(async (runtime: ChatGPTSubscriptionRuntime) => {
    const fake = [...options.runtimes.values()].find((candidate) => candidate.handle.container === runtime.container)
    fake?.stop()
    fake?.release()
  })
  const writeBackend = vi.fn(async (userId: string, value: 'gateway' | 'chatgpt') => {
    backend.set(userId, value)
  })
  const writeModelPreference = vi.fn(async (
    userId: string,
    value: { readonly model: string; readonly reasoningEffort: string },
  ) => {
    preferences.set(userId, value)
  })
  const shutdown = vi.fn(async () => undefined)
  return {
    runtimes: options.runtimes,
    backend,
    opened,
    closed,
    writeBackend,
    writeModelPreference,
    preferences,
    shutdown,
    service: new ChatGPTSubscriptionService({
      openRuntime: opened,
      closeRuntime: closed,
      readBackend: async (userId) => backend.get(userId) ?? 'gateway',
      writeBackend,
      readModelPreference: async (userId) => preferences.get(userId) ?? {
        model: null,
        reasoningEffort: null,
      },
      writeModelPreference,
      shutdownRuntimeService: shutdown,
    }),
  }
}

afterEach(() => {
  vi.useRealTimers()
})

describe('ChatGPTSubscriptionService', () => {
  it('reads a disconnected account and always releases the temporary runtime', async () => {
    const fake = createFakeRuntime({ userId: 'user-1' })
    const harness = createService({ runtimes: new Map([['user-1', fake]]) })

    await expect(harness.service.read('user-1')).resolves.toEqual({ status: 'disconnected' })
    expect(fake.readAccount).toHaveBeenCalledWith({ refreshToken: false })
    expect(harness.closed).toHaveBeenCalledOnce()
    expect(fake.stop).toHaveBeenCalledOnce()
    expect(fake.release).toHaveBeenCalledOnce()
  })

  it('starts one device-code flow, handles an early completion notification, and switches backend', async () => {
    const fake = createFakeRuntime({
      userId: 'user-1',
      emitDuringStart: {
        type: 'notification',
        method: 'account/login/completed',
        params: { loginId: 'login-user-1', success: true, error: null },
      },
    })
    const harness = createService({ runtimes: new Map([['user-1', fake]]) })

    const pending = await harness.service.start('user-1')
    expect(pending).toEqual({
      status: 'pending',
      pending: {
        loginId: 'login-user-1',
        verificationUrl: 'https://auth.openai.com/codex/device',
        userCode: 'CODE-user-1',
      },
    })
    expect(await harness.service.start('user-1')).toEqual(pending)
    expect(harness.opened).toHaveBeenCalledOnce()
    expect(fake.startAccountLogin).toHaveBeenCalledOnce()

    fake.emit({
      type: 'notification',
      method: 'account/login/completed',
      params: { loginId: 'login-user-1', success: true, error: null },
    })
    await vi.waitFor(() => expect(harness.writeBackend).toHaveBeenCalledWith('user-1', 'chatgpt'))
    await vi.waitFor(() => expect(harness.closed).toHaveBeenCalledOnce())
    expect(await harness.service.read('user-1')).toEqual({
      status: 'connected',
      account: { email: 'person@example.com', planType: 'plus' },
      models: [{
        model: 'gpt-5',
        displayName: 'GPT-5',
        description: 'test model',
        isDefault: true,
        defaultReasoningEffort: 'medium',
        supportedReasoningEfforts: [{ reasoningEffort: 'medium', description: 'Balanced' }],
      }],
      selection: { model: 'gpt-5', reasoningEffort: 'medium' },
    })
    expect(fake.readAccount).toHaveBeenCalledWith({ refreshToken: true })
    expect(fake.listModels).toHaveBeenCalledWith({ includeHidden: false })
    expect(harness.closed).toHaveBeenCalledOnce()
    expect(fake.stop).toHaveBeenCalledOnce()
    expect(fake.release).toHaveBeenCalledOnce()

    // The listener was removed and duplicate notifications cannot trigger a second completion.
    fake.emit({
      type: 'notification',
      method: 'account/login/completed',
      params: { loginId: 'login-user-1', success: true, error: null },
    })
    expect(fake.readAccount).toHaveBeenCalledTimes(2)
  })

  it('reports failed and expired flows without retaining the device code', async () => {
    const fake = createFakeRuntime({ userId: 'user-1' })
    const harness = createService({ runtimes: new Map([['user-1', fake]]) })

    await harness.service.start('user-1')
    fake.emit({
      type: 'notification',
      method: 'account/login/completed',
      params: { loginId: 'login-user-1', success: false, error: 'expired' },
    })
    await vi.waitFor(() => expect(harness.closed).toHaveBeenCalledOnce())
    expect(await harness.service.read('user-1')).toEqual({
      status: 'error',
      error: 'CHATGPT_SUBSCRIPTION_LOGIN_FAILED',
    })

    const second = createFakeRuntime({ userId: 'user-1', loginId: 'login-2' })
    harness.runtimes.set('user-1', second)
    vi.useFakeTimers()
    expect((await harness.service.start('user-1')).status).toBe('pending')
    await vi.advanceTimersByTimeAsync(15 * 60 * 1_000)
    expect(await harness.service.read('user-1')).toEqual({
      status: 'error',
      error: 'CHATGPT_DEVICE_CODE_EXPIRED',
    })
    expect(second.stop).toHaveBeenCalledOnce()
  })

  it('cancels a flow, cleans up on cancellation failure, and isolates users', async () => {
    const first = createFakeRuntime({ userId: 'user-1' })
    const second = createFakeRuntime({ userId: 'user-2' })
    second.cancelAccountLogin.mockRejectedValueOnce(new Error('remote cancellation failed'))
    const harness = createService({
      runtimes: new Map([['user-1', first], ['user-2', second]]),
    })

    const firstPending = await harness.service.start('user-1')
    const secondPending = await harness.service.start('user-2')
    expect(firstPending).not.toEqual(secondPending)
    expect(await harness.service.cancel('user-1')).toEqual({ status: 'disconnected' })
    expect(first.cancelAccountLogin).toHaveBeenCalledWith({ loginId: 'login-user-1' })
    expect(first.stop).toHaveBeenCalledOnce()

    await expect(harness.service.cancel('user-2')).resolves.toEqual({
      status: 'error',
      error: 'CHATGPT_SUBSCRIPTION_UNAVAILABLE',
    })
    expect(second.stop).toHaveBeenCalledOnce()
    expect(second.release).toHaveBeenCalledOnce()
    expect(await harness.service.read('user-1')).toEqual({ status: 'disconnected' })
    expect(await harness.service.read('user-2')).toEqual({ status: 'disconnected' })
  })

  it('logs out the managed account and keeps subscription mode selected', async () => {
    const fake = createFakeRuntime({ userId: 'user-1', account: DEFAULT_ACCOUNT })
    const backend = new Map<string, 'gateway' | 'chatgpt'>([['user-1', 'chatgpt']])
    const harness = createService({
      runtimes: new Map([['user-1', fake]]),
      backend,
    })

    await expect(harness.service.logout('user-1')).resolves.toEqual({ status: 'disconnected' })
    expect(fake.logoutAccount).toHaveBeenCalledOnce()
    expect(harness.writeBackend).toHaveBeenCalledWith('user-1', 'chatgpt')
    expect(backend.get('user-1')).toBe('chatgpt')
    expect(harness.shutdown).toHaveBeenCalledOnce()
  })

  it('validates and saves a visible model selection before restarting the runtime service', async () => {
    const fake = createFakeRuntime({ userId: 'user-1', account: DEFAULT_ACCOUNT })
    const harness = createService({ runtimes: new Map([['user-1', fake]]) })

    await expect(harness.service.configure('user-1', {
      model: 'gpt-5',
      reasoningEffort: 'medium',
    })).resolves.toMatchObject({
      status: 'connected',
      selection: { model: 'gpt-5', reasoningEffort: 'medium' },
    })
    expect(harness.writeModelPreference).toHaveBeenCalledWith('user-1', {
      model: 'gpt-5',
      reasoningEffort: 'medium',
    })
    expect(harness.preferences.get('user-1')).toEqual({
      model: 'gpt-5',
      reasoningEffort: 'medium',
    })
    expect(harness.shutdown).toHaveBeenCalledOnce()

    const second = createFakeRuntime({ userId: 'user-1', account: DEFAULT_ACCOUNT })
    harness.runtimes.set('user-1', second)
    await expect(harness.service.configure('user-1', {
      model: 'hidden-or-missing',
      reasoningEffort: 'medium',
    })).resolves.toEqual({
      status: 'error',
      error: 'CHATGPT_SUBSCRIPTION_SELECTION_INVALID',
    })
    expect(harness.writeModelPreference).toHaveBeenCalledTimes(1)
  })

  it('does not expose runtime errors or secrets when the user lease is busy', async () => {
    const openRuntime = vi.fn(async () => {
      throw new Error('ASSISTANT_RUNTIME_OWNERSHIP_BUSY: bearer-secret-should-not-leak')
    })
    const backend = new Map<string, 'gateway' | 'chatgpt'>([['user-1', 'chatgpt']])
    const harness = createService({
      runtimes: new Map(),
      backend,
      openRuntime,
    })

    await expect(harness.service.read('user-1')).resolves.toEqual({ status: 'connected' })
    await expect(harness.service.start('user-1')).resolves.toEqual({
      status: 'error',
      error: 'CHATGPT_SUBSCRIPTION_BUSY',
    })
    expect(JSON.stringify(await harness.service.start('user-1'))).not.toContain('bearer-secret')
  })
})

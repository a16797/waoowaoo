import { randomUUID } from 'node:crypto'
import type {
  RuntimeAccount,
  RuntimeAccountLoginStartResponse,
  RuntimeEvent,
  RuntimeModel,
} from '@/lib/codex-runtime/runtime-adapter'
import type { RuntimeContainerHandle } from '@/lib/codex-runtime/runtime-container'
import {
  buildRuntimeContainerScopeId,
  type RuntimeSessionOwnershipClaim,
  type RuntimeSessionScope,
} from '@/lib/codex-runtime/runtime-session-manager'
import {
  createRuntimeContainerAdapter,
  readCodexRuntimeConfig,
} from '@/lib/codex-runtime/runtime-config'
import { AssistantRuntimePersistence } from '@/lib/assistant-runtime/runtime-persistence'
import { RedisAssistantRuntimeOwnership } from '@/lib/assistant-runtime/runtime-ownership'
import { shutdownAssistantRuntimeService } from '@/lib/assistant-runtime/singleton'
import {
  readAssistantBackendForUser,
  writeAssistantBackendForUser,
} from '@/lib/assistant-backend-server'
import {
  readChatGPTModelPreferenceForUser,
  resolveChatGPTModelSelection,
  validateChatGPTModelSelection,
  visibleChatGPTModels,
  writeChatGPTModelPreferenceForUser,
  type ChatGPTModelPreference,
  type ChatGPTModelSelection,
} from '@/lib/chatgpt-subscription/model-preference'

export type ChatGPTSubscriptionModel = {
  readonly model: string
  readonly displayName: string
  readonly description: string
  readonly isDefault: boolean
  readonly defaultReasoningEffort: string
  readonly supportedReasoningEfforts: readonly {
    readonly reasoningEffort: string
    readonly description: string
  }[]
}

export type ChatGPTSubscriptionResponse = {
  readonly status: 'disconnected' | 'pending' | 'connected' | 'error'
  readonly account?: {
    readonly email?: string
    readonly planType?: string
  }
  readonly pending?: {
    readonly loginId: string
    readonly verificationUrl: string
    readonly userCode: string
  }
  readonly models?: readonly ChatGPTSubscriptionModel[]
  readonly selection?: ChatGPTModelSelection
  readonly error?: string
}

type ActiveLogin = {
  readonly userId: string
  readonly scope: RuntimeSessionScope
  readonly ownership: RuntimeSessionOwnershipClaim
  readonly materialization: Awaited<ReturnType<AssistantRuntimePersistence['materialize']>>
  readonly container: RuntimeContainerHandle
  readonly login: RuntimeAccountLoginStartResponse
  unsubscribe: () => void
  readonly expires: NodeJS.Timeout
  closing: boolean
  completing: boolean
}

export type ChatGPTSubscriptionRuntime = Omit<
  ActiveLogin,
  'login' | 'unsubscribe' | 'expires' | 'closing' | 'completing'
>

export type ChatGPTSubscriptionServiceOptions = {
  /** Test seam; production uses the real Docker/local runtime factory. */
  readonly openRuntime?: (userId: string) => Promise<ChatGPTSubscriptionRuntime>
  /** Test seam; production closes the runtime and releases its lease. */
  readonly closeRuntime?: (runtime: ChatGPTSubscriptionRuntime) => Promise<void>
  readonly readBackend?: (userId: string) => Promise<Awaited<ReturnType<typeof readAssistantBackendForUser>>>
  readonly writeBackend?: typeof writeAssistantBackendForUser
  readonly readModelPreference?: (userId: string) => Promise<ChatGPTModelPreference>
  readonly writeModelPreference?: (userId: string, selection: ChatGPTModelSelection) => Promise<void>
  readonly shutdownRuntimeService?: typeof shutdownAssistantRuntimeService
}

type SubscriptionProcessState = typeof globalThis & {
  __waoChatGPTSubscriptionService?: ChatGPTSubscriptionService
}

const LOGIN_PROJECT_ID = 'chatgpt-subscription-login'
const LOGIN_TIMEOUT_MS = 15 * 60 * 1_000
const TERMINAL_CACHE_MS = 60 * 1_000

function processState(): SubscriptionProcessState {
  return globalThis as SubscriptionProcessState
}

function publicAccount(account: RuntimeAccount): ChatGPTSubscriptionResponse['account'] {
  if (account.type !== 'chatgpt') return undefined
  return {
    ...(account.email ? { email: account.email } : {}),
    planType: account.planType,
  }
}

function pendingResponse(login: RuntimeAccountLoginStartResponse): ChatGPTSubscriptionResponse {
  return {
    status: 'pending',
    pending: {
      loginId: login.loginId,
      verificationUrl: login.verificationUrl,
      userCode: login.userCode,
    },
  }
}

function publicModels(models: readonly RuntimeModel[]): readonly ChatGPTSubscriptionModel[] {
  return visibleChatGPTModels(models).map((model) => ({
    model: model.model,
    displayName: model.displayName,
    description: model.description,
    isDefault: model.isDefault,
    defaultReasoningEffort: model.defaultReasoningEffort,
    supportedReasoningEfforts: model.supportedReasoningEfforts.map((option) => ({
      reasoningEffort: option.reasoningEffort,
      description: option.description,
    })),
  }))
}

function runtimeErrorCode(error: unknown): string {
  const message = error instanceof Error ? error.message : ''
  if (message.includes('OWNERSHIP_BUSY')) return 'CHATGPT_SUBSCRIPTION_BUSY'
  if (message.includes('DEVICE_CODE')) return 'CHATGPT_DEVICE_CODE_UNAVAILABLE'
  if (message.includes('SELECTION_INVALID')) return 'CHATGPT_SUBSCRIPTION_SELECTION_INVALID'
  if (message.includes('NOT_CONNECTED')) return 'CHATGPT_SUBSCRIPTION_NOT_CONNECTED'
  if (message.includes('LOGIN')) return 'CHATGPT_SUBSCRIPTION_LOGIN_FAILED'
  return 'CHATGPT_SUBSCRIPTION_UNAVAILABLE'
}

export class ChatGPTSubscriptionService {
  private readonly active = new Map<string, ActiveLogin>()
  private readonly terminal = new Map<string, {
    readonly value: ChatGPTSubscriptionResponse
    readonly expiresAt: number
  }>()
  private readonly openRuntimeImpl: (userId: string) => Promise<ChatGPTSubscriptionRuntime>
  private readonly closeRuntimeImpl: (runtime: ChatGPTSubscriptionRuntime) => Promise<void>
  private readonly readBackendImpl: NonNullable<ChatGPTSubscriptionServiceOptions['readBackend']>
  private readonly writeBackendImpl: typeof writeAssistantBackendForUser
  private readonly readModelPreferenceImpl: NonNullable<ChatGPTSubscriptionServiceOptions['readModelPreference']>
  private readonly writeModelPreferenceImpl: NonNullable<ChatGPTSubscriptionServiceOptions['writeModelPreference']>
  private readonly shutdownRuntimeServiceImpl: typeof shutdownAssistantRuntimeService

  constructor(options: ChatGPTSubscriptionServiceOptions = {}) {
    this.openRuntimeImpl = options.openRuntime ?? (async (userId) => await this.openRuntime(userId))
    this.closeRuntimeImpl = options.closeRuntime ?? (async (runtime) => await this.closeRuntime(runtime))
    this.readBackendImpl = options.readBackend ?? readAssistantBackendForUser
    this.writeBackendImpl = options.writeBackend ?? writeAssistantBackendForUser
    this.readModelPreferenceImpl = options.readModelPreference ?? readChatGPTModelPreferenceForUser
    this.writeModelPreferenceImpl = options.writeModelPreference ?? writeChatGPTModelPreferenceForUser
    this.shutdownRuntimeServiceImpl = options.shutdownRuntimeService ?? shutdownAssistantRuntimeService
  }

  private async connectedResponse(
    userId: string,
    account: RuntimeAccount,
    models: readonly RuntimeModel[],
  ): Promise<ChatGPTSubscriptionResponse> {
    const preference = await this.readModelPreferenceImpl(userId)
    return {
      status: 'connected',
      account: publicAccount(account),
      models: publicModels(models),
      selection: resolveChatGPTModelSelection(models, preference),
    }
  }

  async read(userId: string): Promise<ChatGPTSubscriptionResponse> {
    const active = this.active.get(userId)
    if (active) return pendingResponse(active.login)
    const terminal = this.terminal.get(userId)
    if (terminal && terminal.expiresAt > Date.now()) return terminal.value
    this.terminal.delete(userId)

    try {
      const runtime = await this.openRuntimeImpl(userId)
      try {
        const account = await runtime.container.runtime.readAccount({ refreshToken: false })
        if (account.account?.type === 'chatgpt') {
          const models = await runtime.container.runtime.listModels({ includeHidden: false })
          return await this.connectedResponse(userId, account.account, models.data)
        }
        return { status: 'disconnected' }
      } finally {
        await this.closeRuntimeImpl(runtime)
      }
    } catch (error) {
      if (runtimeErrorCode(error) === 'CHATGPT_SUBSCRIPTION_BUSY') {
        const backend = await this.readBackendImpl(userId)
        return { status: backend === 'chatgpt' ? 'connected' : 'disconnected' }
      }
      return { status: 'error', error: runtimeErrorCode(error) }
    }
  }

  async start(userId: string): Promise<ChatGPTSubscriptionResponse> {
    const existing = this.active.get(userId)
    if (existing) return pendingResponse(existing.login)
    this.terminal.delete(userId)

    let runtime: ChatGPTSubscriptionRuntime | null = null
    let runtimeUnsubscribe: (() => void) | null = null
    try {
      runtime = await this.openRuntimeImpl(userId)
      const queuedEvents: RuntimeEvent[] = []
      let activeLogin: ActiveLogin | null = null
      runtimeUnsubscribe = runtime.container.runtime.subscribe((event) => {
        if (activeLogin) this.handleRuntimeEvent(activeLogin, event)
        else queuedEvents.push(event)
      })
      const account = await runtime.container.runtime.readAccount({ refreshToken: false })
      if (account.account?.type === 'chatgpt') {
        const models = await runtime.container.runtime.listModels({ includeHidden: false })
        runtimeUnsubscribe?.()
        runtimeUnsubscribe = null
        await this.writeBackendImpl(userId, 'chatgpt')
        const response = await this.connectedResponse(userId, account.account, models.data)
        await this.closeRuntimeImpl(runtime)
        runtime = null
        await this.shutdownRuntimeServiceImpl()
        return response
      }

      const login = await runtime.container.runtime.startAccountLogin({ type: 'chatgptDeviceCode' })
      const expires = setTimeout(() => {
        const active = this.active.get(userId)
        if (!active || active.login.loginId !== login.loginId) return
        void this.finish(active, {
          status: 'error',
          error: 'CHATGPT_DEVICE_CODE_EXPIRED',
        })
      }, LOGIN_TIMEOUT_MS)
      expires.unref()
      const loginState: ActiveLogin = {
        ...runtime,
        login,
        unsubscribe: () => undefined,
        expires,
        closing: false,
        completing: false,
      }
      loginState.unsubscribe = () => {
        const unsubscribe = runtimeUnsubscribe
        runtimeUnsubscribe = null
        unsubscribe?.()
      }
      activeLogin = loginState
      this.active.set(userId, loginState)
      const queued = queuedEvents.splice(0)
      for (const event of queued) this.handleRuntimeEvent(loginState, event)
      return pendingResponse(login)
    } catch (error) {
      runtimeUnsubscribe?.()
      runtimeUnsubscribe = null
      if (runtime) await this.closeRuntimeImpl(runtime).catch(() => undefined)
      return { status: 'error', error: runtimeErrorCode(error) }
    }
  }

  async cancel(userId: string): Promise<ChatGPTSubscriptionResponse> {
    const active = this.active.get(userId)
    if (!active) return { status: 'disconnected' }
    let cancellationError: unknown = null
    try {
      await active.container.runtime.cancelAccountLogin({ loginId: active.login.loginId })
    } catch (error) {
      cancellationError = error
    } finally {
      await this.finish(active, { status: 'disconnected' })
    }
    if (cancellationError) {
      return { status: 'error', error: runtimeErrorCode(cancellationError) }
    }
    return { status: 'disconnected' }
  }

  async logout(userId: string): Promise<ChatGPTSubscriptionResponse> {
    const active = this.active.get(userId)
    if (active) await this.cancel(userId)
    this.terminal.delete(userId)

    try {
      const runtime = await this.openRuntimeImpl(userId)
      try {
        await runtime.container.runtime.logoutAccount()
        await this.writeBackendImpl(userId, 'chatgpt')
      } finally {
        await this.closeRuntimeImpl(runtime)
      }
      await this.shutdownRuntimeServiceImpl()
      return { status: 'disconnected' }
    } catch (error) {
      return { status: 'error', error: runtimeErrorCode(error) }
    }
  }

  async configure(
    userId: string,
    requested: { readonly model: string; readonly reasoningEffort: string },
  ): Promise<ChatGPTSubscriptionResponse> {
    if (this.active.has(userId)) {
      return { status: 'error', error: 'CHATGPT_SUBSCRIPTION_BUSY' }
    }
    this.terminal.delete(userId)

    let runtime: ChatGPTSubscriptionRuntime | null = null
    try {
      runtime = await this.openRuntimeImpl(userId)
      const account = await runtime.container.runtime.readAccount({ refreshToken: false })
      if (account.account?.type !== 'chatgpt') {
        throw new Error('CHATGPT_SUBSCRIPTION_NOT_CONNECTED')
      }
      const models = await runtime.container.runtime.listModels({ includeHidden: false })
      const selection = validateChatGPTModelSelection(models.data, requested)
      await this.writeModelPreferenceImpl(userId, selection)
      const response = await this.connectedResponse(userId, account.account, models.data)
      await this.closeRuntimeImpl(runtime)
      runtime = null
      await this.shutdownRuntimeServiceImpl()
      return response
    } catch (error) {
      if (runtime) await this.closeRuntimeImpl(runtime).catch(() => undefined)
      return { status: 'error', error: runtimeErrorCode(error) }
    }
  }

  private handleRuntimeEvent(active: ActiveLogin, event: RuntimeEvent): void {
    if (event.type !== 'notification' || event.method !== 'account/login/completed') return
    if (event.params.loginId !== active.login.loginId) return
    if (event.params.success !== true) {
      void this.finish(active, {
        status: 'error',
        error: 'CHATGPT_SUBSCRIPTION_LOGIN_FAILED',
      })
      return
    }
    if (active.completing || active.closing) return
    active.completing = true
    void this.complete(active)
  }

  private async complete(active: ActiveLogin): Promise<void> {
    try {
      const [account, models] = await Promise.all([
        active.container.runtime.readAccount({ refreshToken: true }),
        active.container.runtime.listModels({ includeHidden: false }),
      ])
      if (account.account?.type !== 'chatgpt') {
        throw new Error('CHATGPT_SUBSCRIPTION_ACCOUNT_MISSING')
      }
      if (!models.data.some((model) => model.isDefault && !model.hidden)) {
        throw new Error('CHATGPT_SUBSCRIPTION_DEFAULT_MODEL_MISSING')
      }
      await this.writeBackendImpl(active.userId, 'chatgpt')
      const response = await this.connectedResponse(active.userId, account.account, models.data)
      await this.finish(active, response)
      await this.shutdownRuntimeServiceImpl()
    } catch {
      await this.finish(active, {
        status: 'error',
        error: 'CHATGPT_SUBSCRIPTION_LOGIN_FAILED',
      })
    }
  }

  private async finish(
    active: ActiveLogin,
    value: ChatGPTSubscriptionResponse,
  ): Promise<void> {
    if (active.closing) return
    active.closing = true
    if (this.active.get(active.userId) === active) this.active.delete(active.userId)
    clearTimeout(active.expires)
    try {
      active.unsubscribe()
    } catch {
      // Runtime shutdown and lease release must still happen if a listener
      // implementation fails while being removed.
    }
    this.terminal.set(active.userId, {
      value,
      expiresAt: Date.now() + TERMINAL_CACHE_MS,
    })
    await this.closeRuntimeImpl(active).catch(() => undefined)
  }

  private async openRuntime(userId: string): Promise<{
    readonly userId: string
    readonly scope: RuntimeSessionScope
    readonly ownership: RuntimeSessionOwnershipClaim
    readonly materialization: Awaited<ReturnType<AssistantRuntimePersistence['materialize']>>
    readonly container: RuntimeContainerHandle
  }> {
    const config = readCodexRuntimeConfig()
    const scope = { userId, projectId: LOGIN_PROJECT_ID }
    const ownerToken = randomUUID()
    const ownership = await new RedisAssistantRuntimeOwnership().acquire(scope, ownerToken, 'user')
    const persistence = new AssistantRuntimePersistence({ hostRoot: config.hostRoot })
    let materialization: Awaited<ReturnType<AssistantRuntimePersistence['materialize']>> | null = null
    let container: RuntimeContainerHandle | null = null
    try {
      const adapter = createRuntimeContainerAdapter(config, {
        clientInfo: {
          name: 'waoowaoo',
          title: 'Wao ChatGPT Subscription',
          version: process.env.npm_package_version?.trim() || 'development',
        },
      })
      const scopeId = buildRuntimeContainerScopeId(scope, 'user')
      await adapter.reconcile(scopeId)
      materialization = await persistence.materialize(scope, 'user')
      container = await adapter.launch({
        scopeId,
        ownerToken,
        credentialScope: 'user',
        materialization,
        environment: { WAO_MCP_CHATGPT_AUTH_FLOW: '1' },
      })
      await container.runtime.initialize()
      return { userId, scope, ownership, materialization, container }
    } catch (error) {
      if (container) await container.stop('force').catch(() => undefined)
      if (materialization) {
        await persistence.destroyMaterialization(materialization).catch(() => undefined)
      }
      await ownership.release().catch(() => undefined)
      throw error
    }
  }

  private async closeRuntime(input: {
    readonly scope: RuntimeSessionScope
    readonly ownership: RuntimeSessionOwnershipClaim
    readonly materialization: Awaited<ReturnType<AssistantRuntimePersistence['materialize']>>
    readonly container: RuntimeContainerHandle
  }): Promise<void> {
    const config = readCodexRuntimeConfig()
    const persistence = new AssistantRuntimePersistence({ hostRoot: config.hostRoot })
    try {
      await input.container.stop('graceful')
    } finally {
      await persistence.destroyMaterialization(input.materialization).catch(() => undefined)
      await input.ownership.release().catch(() => undefined)
    }
  }
}

export function getChatGPTSubscriptionService(): ChatGPTSubscriptionService {
  const state = processState()
  state.__waoChatGPTSubscriptionService ??= new ChatGPTSubscriptionService()
  return state.__waoChatGPTSubscriptionService
}

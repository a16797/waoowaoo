import { afterEach, describe, expect, it, vi } from 'vitest'
import type {
  RuntimeAdapter,
  RuntimeInitializeResult,
} from '@/lib/codex-runtime/runtime-adapter'
import type {
  RuntimeContainerAdapter,
  RuntimeContainerHandle,
} from '@/lib/codex-runtime/runtime-container'
import {
  buildRuntimeContainerScopeId,
  RuntimeSessionManager,
  type RuntimeCredentialScope,
  type RuntimeSessionOwnership,
  type RuntimeSessionOwnershipClaim,
  type RuntimeSessionPersistence,
  type RuntimeSessionScope,
} from '@/lib/codex-runtime/runtime-session-manager'

const managers: RuntimeSessionManager[] = []

afterEach(async () => {
  await Promise.all(managers.splice(0).map(async (manager) => await manager.shutdownAll()))
})

class FakeOwnership implements RuntimeSessionOwnership {
  readonly acquired: Array<{ scope: RuntimeSessionScope; credentialScope: RuntimeCredentialScope }> = []
  private readonly held = new Set<string>()

  async acquire(
    scope: RuntimeSessionScope,
    ownerToken: string,
    credentialScope: RuntimeCredentialScope = 'project',
  ): Promise<RuntimeSessionOwnershipClaim> {
    const key = credentialScope === 'user'
      ? `user:${scope.userId}`
      : `project:${scope.userId}:${scope.projectId}`
    if (this.held.has(key)) throw new Error('ASSISTANT_RUNTIME_OWNERSHIP_BUSY')
    this.held.add(key)
    this.acquired.push({ scope, credentialScope })
    let active = true
    return {
      ownerToken,
      lost: new Promise<void>(() => undefined),
      assertCurrent: async () => {
        if (!active) throw new Error('ASSISTANT_RUNTIME_OWNERSHIP_LOST')
      },
      release: async () => {
        if (!active) return
        active = false
        this.held.delete(key)
      },
    }
  }
}

class FakePersistence implements RuntimeSessionPersistence {
  readonly materialized: Array<{ scope: RuntimeSessionScope; credentialScope: RuntimeCredentialScope }> = []
  async reconcileBeforeStart(): Promise<void> {}
  async materialize(scope: RuntimeSessionScope, credentialScope: RuntimeCredentialScope = 'project') {
    this.materialized.push({ scope, credentialScope })
    return {
      hostWorkspaceDirectory: `C:/runtime/${scope.projectId}/workspace`,
      hostCodexHomeDirectory: `C:/runtime/${credentialScope}/${scope.userId}`,
    }
  }
  async destroyMaterialization(): Promise<void> {}
  async clearScope(): Promise<void> {}
}

function fakeRuntime(): RuntimeAdapter {
  const initialize: RuntimeInitializeResult = {
    userAgent: 'test',
    codexHome: '/runtime',
    platformFamily: 'test',
    platformOs: 'test',
    raw: {},
  }
  return {
    closed: false,
    initialize: vi.fn().mockResolvedValue(initialize),
    readAccount: vi.fn(),
    startAccountLogin: vi.fn(),
    cancelAccountLogin: vi.fn(),
    logoutAccount: vi.fn(),
    listModels: vi.fn(),
    startThread: vi.fn(),
    resumeThread: vi.fn(),
    readThread: vi.fn(),
    listSkills: vi.fn(),
    startTurn: vi.fn(),
    steerTurn: vi.fn(),
    interruptTurn: vi.fn(),
    hasPendingServerRequest: vi.fn(),
    respondToServerRequest: vi.fn(),
    subscribe: vi.fn(() => () => undefined),
    shutdown: vi.fn().mockResolvedValue(undefined),
  }
}

function createManager(input: {
  readonly ownership: FakeOwnership
  readonly persistence: FakePersistence
  readonly reconciled: string[]
  readonly launched: Array<{ readonly scopeId: string; readonly credentialScope?: RuntimeCredentialScope }>
}) {
  const runtime = fakeRuntime()
  const container: RuntimeContainerAdapter = {
    reconcile: vi.fn(async (scopeId: string) => { input.reconciled.push(scopeId) }),
    launch: vi.fn(async (request): Promise<RuntimeContainerHandle> => {
      input.launched.push({ scopeId: request.scopeId, credentialScope: request.credentialScope })
      return {
      runtime,
      runtimeWorkspaceDirectory: '/workspace',
      identity: `container-${input.reconciled.length}`,
      stop: vi.fn().mockResolvedValue(undefined),
      }
    }),
  }
  const manager = new RuntimeSessionManager({
    container,
    persistence: input.persistence,
    ownership: input.ownership,
    idleTimeoutMs: 60_000,
    waitForTurnSettlement: async () => undefined,
    onError: () => undefined,
  })
  managers.push(manager)
  return { manager, container }
}

describe('RuntimeSessionManager credential scope', () => {
  it('uses one user container scope for subscription sessions and blocks a second project', async () => {
    const input = {
      ownership: new FakeOwnership(),
      persistence: new FakePersistence(),
      reconciled: [] as string[],
      launched: [] as Array<{ readonly scopeId: string; readonly credentialScope?: RuntimeCredentialScope }>,
    }
    const { manager, container } = createManager(input)
    const first = { userId: 'user-1', projectId: 'project-a' }
    const second = { userId: 'user-1', projectId: 'project-b' }

    await manager.ensure(first, {
      environment: { WAO_MCP_RUNTIME_BEARER_TOKEN: 'token-a' },
      ownerToken: 'owner-a',
      credentialScope: 'user',
    })
    await expect(manager.ensure(second, {
      environment: { WAO_MCP_RUNTIME_BEARER_TOKEN: 'token-b' },
      ownerToken: 'owner-b',
      credentialScope: 'user',
    })).rejects.toThrow('ASSISTANT_RUNTIME_OWNERSHIP_BUSY')

    expect(input.reconciled).toEqual([buildRuntimeContainerScopeId(first, 'user')])
    expect(input.launched[0]).toEqual({
      scopeId: buildRuntimeContainerScopeId(first, 'user'),
      credentialScope: 'user',
    })
    expect(vi.mocked(container.launch)).toHaveBeenCalledTimes(1)
    expect(input.persistence.materialized[0].credentialScope).toBe('user')
  })

  it('keeps gateway container scope project-specific', async () => {
    const input = {
      ownership: new FakeOwnership(),
      persistence: new FakePersistence(),
      reconciled: [] as string[],
      launched: [] as Array<{ readonly scopeId: string; readonly credentialScope?: RuntimeCredentialScope }>,
    }
    const { manager } = createManager(input)
    const first = { userId: 'user-1', projectId: 'project-a' }
    const second = { userId: 'user-1', projectId: 'project-b' }

    await manager.ensure(first, {
      environment: { WAO_MCP_RUNTIME_BEARER_TOKEN: 'token-a' },
      ownerToken: 'owner-a',
      credentialScope: 'project',
    })
    await manager.ensure(second, {
      environment: { WAO_MCP_RUNTIME_BEARER_TOKEN: 'token-b' },
      ownerToken: 'owner-b',
      credentialScope: 'project',
    })

    expect(input.reconciled).toEqual([
      buildRuntimeContainerScopeId(first, 'project'),
      buildRuntimeContainerScopeId(second, 'project'),
    ])
    expect(input.launched).toEqual([
      { scopeId: buildRuntimeContainerScopeId(first, 'project'), credentialScope: 'project' },
      { scopeId: buildRuntimeContainerScopeId(second, 'project'), credentialScope: 'project' },
    ])
    expect(input.persistence.materialized.map((item) => item.credentialScope)).toEqual(['project', 'project'])
  })
})

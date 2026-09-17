import { beforeEach, describe, expect, it, vi } from 'vitest'

const fakeRedis = vi.hoisted(() => {
  const values = new Map<string, string>()
  return {
    values,
    set: vi.fn(async (key: string, value: string) => {
      if (values.has(key)) return null
      values.set(key, value)
      return 'OK'
    }),
    get: vi.fn(async (key: string) => values.get(key) ?? null),
    mget: vi.fn(async (...keys: string[]) => keys.map((key) => values.get(key) ?? null)),
    eval: vi.fn(async (script: string, _keyCount: number, key: string, owner: string) => {
      if (values.get(key) !== owner) return 0
      if (script.includes('PEXPIRE')) return 1
      if (script.includes('DEL')) {
        values.delete(key)
        return 1
      }
      return 0
    }),
  }
})

vi.mock('@/lib/redis', () => ({ redis: fakeRedis }))

import {
  hasAssistantRuntimeOwnership,
  RedisAssistantRuntimeOwnership,
} from '@/lib/assistant-runtime/runtime-ownership'

beforeEach(() => {
  fakeRedis.values.clear()
  vi.clearAllMocks()
})

describe('RedisAssistantRuntimeOwnership credential scopes', () => {
  it('uses distinct user and project lease keys and validates either kind', async () => {
    const ownership = new RedisAssistantRuntimeOwnership()
    const scope = { userId: 'user-1', projectId: 'project-a' }
    const userClaim = await ownership.acquire(scope, 'user-owner', 'user')
    const userKey = String(fakeRedis.set.mock.calls[0]?.[0])
    expect(userKey).toContain(':user:v3:')
    await userClaim.assertCurrent()
    expect(await hasAssistantRuntimeOwnership(scope, 'user-owner')).toBe(true)

    const projectClaim = await ownership.acquire(scope, 'project-owner', 'project')
    const projectKey = String(fakeRedis.set.mock.calls[1]?.[0])
    expect(projectKey).toContain(':project:v3:')
    await projectClaim.assertCurrent()
    expect(await hasAssistantRuntimeOwnership(scope, 'project-owner')).toBe(true)

    await userClaim.release()
    expect(await hasAssistantRuntimeOwnership(scope, 'user-owner')).toBe(false)
    await projectClaim.release()
    expect(await hasAssistantRuntimeOwnership(scope, 'project-owner')).toBe(false)
  })

  it('prevents two leases with the same credential scope', async () => {
    const ownership = new RedisAssistantRuntimeOwnership()
    const scope = { userId: 'user-1', projectId: 'project-a' }
    const claim = await ownership.acquire(scope, 'owner-a', 'user')
    await expect(ownership.acquire(
      { userId: 'user-1', projectId: 'project-b' },
      'owner-b',
      'user',
    )).rejects.toThrow('ASSISTANT_RUNTIME_OWNERSHIP_BUSY')
    await claim.release()
  })
})

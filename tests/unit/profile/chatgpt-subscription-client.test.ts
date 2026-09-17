import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  getChatGPTSubscription,
  parseChatGPTSubscriptionResponse,
  postChatGPTSubscriptionAction,
} from '@/lib/chatgpt-subscription/client'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('ChatGPT subscription client', () => {
  it('accepts the public response and strips fields outside the UI contract', () => {
    expect(parseChatGPTSubscriptionResponse({
      status: 'connected',
      account: { email: 'user@example.com', planType: 'plus' },
      accessToken: 'must-not-reach-the-client',
    })).toEqual({
      status: 'connected',
      account: { email: 'user@example.com', planType: 'plus' },
    })
  })

  it('requires complete device-code details while authorization is pending', () => {
    expect(parseChatGPTSubscriptionResponse({
      status: 'pending',
      pending: { loginId: 'login-1', userCode: 'ABCD-1234' },
    })).toBeNull()
    expect(parseChatGPTSubscriptionResponse({
      status: 'connected',
      account: { email: 123 },
    })).toBeNull()
    expect(parseChatGPTSubscriptionResponse({
      status: 'unknown',
    })).toBeNull()
  })

  it('uses GET for status and POST with an explicit action for mutations', async () => {
    const calls: Array<{ input: RequestInfo | URL; init?: RequestInit }> = []
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      calls.push({ input, init })
      return Response.json({ status: 'disconnected' })
    })

    await expect(getChatGPTSubscription()).resolves.toEqual({ status: 'disconnected' })
    await expect(postChatGPTSubscriptionAction('start')).resolves.toEqual({ status: 'disconnected' })

    expect(calls).toHaveLength(2)
    expect(calls[0]?.input).toBe('/api/chatgpt-subscription')
    expect(calls[0]?.init).toMatchObject({ headers: expect.any(Headers) })
    expect(new Headers(calls[0]?.init?.headers).get('Accept-Language')).toBe('zh')
    expect(calls[1]?.init).toMatchObject({ method: 'POST' })
    expect(JSON.parse(String(calls[1]?.init?.body))).toEqual({ action: 'start' })
  })
})

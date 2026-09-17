import { NextRequest, NextResponse } from 'next/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  requireUserAuth: vi.fn(),
  subscriptionService: {
    read: vi.fn(),
    start: vi.fn(),
    cancel: vi.fn(),
    logout: vi.fn(),
    configure: vi.fn(),
  },
}))

vi.mock('@/lib/api-auth', () => ({
  requireUserAuth: mocks.requireUserAuth,
  isErrorResponse: (value: unknown) => value instanceof Response,
}))

vi.mock('@/lib/chatgpt-subscription/server', () => ({
  getChatGPTSubscriptionService: () => mocks.subscriptionService,
}))

vi.mock('@/lib/api-errors', () => ({
  apiHandler: <T extends (...args: never[]) => unknown>(handler: T): T => handler,
  ApiError: class FakeApiError extends Error {
    constructor(_code: string, details?: { readonly code?: string }) {
      super(details?.code ?? _code)
    }
  },
}))

import { GET, POST } from '@/app/api/chatgpt-subscription/route'

function request(method: 'GET' | 'POST', body?: unknown): NextRequest {
  return new NextRequest('http://localhost/api/chatgpt-subscription', {
    method,
    ...(body === undefined
      ? {}
      : {
          headers: { 'Content-Type': 'application/json', Origin: 'http://localhost' },
          body: JSON.stringify(body),
        }),
  })
}

function auth(userId = 'user-1') {
  return { session: { user: { id: userId } } }
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.requireUserAuth.mockResolvedValue(auth())
  mocks.subscriptionService.read.mockResolvedValue({ status: 'disconnected' })
  mocks.subscriptionService.start.mockResolvedValue({ status: 'pending' })
  mocks.subscriptionService.cancel.mockResolvedValue({ status: 'disconnected' })
  mocks.subscriptionService.logout.mockResolvedValue({ status: 'disconnected' })
  mocks.subscriptionService.configure.mockResolvedValue({ status: 'connected' })
})

describe('ChatGPT subscription route', () => {
  it('rejects unauthenticated GET and does not touch the subscription service', async () => {
    const unauthorized = NextResponse.json({ success: false }, { status: 401 })
    mocks.requireUserAuth.mockResolvedValueOnce(unauthorized)

    const response = await GET(request('GET'), { params: Promise.resolve({}) })

    expect(response).toBe(unauthorized)
    expect(response.status).toBe(401)
    expect(mocks.subscriptionService.read).not.toHaveBeenCalled()
  })

  it('reads status for the authenticated user', async () => {
    const response = await GET(request('GET'), { params: Promise.resolve({}) })

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ status: 'disconnected' })
    expect(mocks.subscriptionService.read).toHaveBeenCalledWith('user-1')
  })

  it('validates the POST action before dispatching it', async () => {
    await expect(POST(request('POST', { action: 'reveal-token' }), { params: Promise.resolve({}) }))
      .rejects.toThrow('CHATGPT_SUBSCRIPTION_ACTION_INVALID')
    expect(mocks.subscriptionService.start).not.toHaveBeenCalled()
    expect(mocks.subscriptionService.cancel).not.toHaveBeenCalled()
    expect(mocks.subscriptionService.logout).not.toHaveBeenCalled()
  })

  it('rejects a cross-origin state-changing request', async () => {
    const crossOrigin = new NextRequest('http://localhost/api/chatgpt-subscription', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'https://attacker.example' },
      body: JSON.stringify({ action: 'start' }),
    })
    await expect(POST(crossOrigin, { params: Promise.resolve({}) }))
      .rejects.toThrow('CHATGPT_SUBSCRIPTION_ORIGIN_INVALID')
    expect(mocks.subscriptionService.start).not.toHaveBeenCalled()
  })

  it('dispatches only the supported action for the authenticated user', async () => {
    const response = await POST(request('POST', { action: 'start' }), { params: Promise.resolve({}) })

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ status: 'pending' })
    expect(mocks.subscriptionService.start).toHaveBeenCalledWith('user-1')
  })

  it('validates and dispatches a model configuration for the authenticated user', async () => {
    const response = await POST(request('POST', {
      action: 'configure',
      model: 'gpt-test',
      reasoningEffort: 'high',
    }), { params: Promise.resolve({}) })

    expect(response.status).toBe(200)
    expect(mocks.subscriptionService.configure).toHaveBeenCalledWith('user-1', {
      model: 'gpt-test',
      reasoningEffort: 'high',
    })

    await expect(POST(request('POST', {
      action: 'configure',
      model: ' gpt-test ',
      reasoningEffort: 'high',
    }), { params: Promise.resolve({}) })).rejects.toThrow('CHATGPT_SUBSCRIPTION_SELECTION_REQUIRED')
  })
})

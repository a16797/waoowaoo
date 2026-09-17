import { NextRequest, NextResponse } from 'next/server'
import { ApiError, apiHandler } from '@/lib/api-errors'
import { isErrorResponse, requireUserAuth } from '@/lib/api-auth'
import { getChatGPTSubscriptionService } from '@/lib/chatgpt-subscription/server'

export const GET = apiHandler(async () => {
  const auth = await requireUserAuth()
  if (isErrorResponse(auth)) return auth
  const result = await getChatGPTSubscriptionService().read(auth.session.user.id)
  return NextResponse.json(result)
})

function assertSameOrigin(request: NextRequest): void {
  const origin = request.headers.get('origin')
  const forwardedHost = request.headers.get('x-forwarded-host')?.split(',')[0]?.trim()
  const host = forwardedHost || request.headers.get('host')?.trim() || request.nextUrl.host
  const forwardedProtocol = request.headers.get('x-forwarded-proto')?.split(',')[0]?.trim()
  const protocol = forwardedProtocol || request.nextUrl.protocol.replace(/:$/u, '')
  let parsed: URL
  try {
    if (!origin || !host) throw new Error('missing origin')
    parsed = new URL(origin)
  } catch {
    throw new ApiError('INVALID_PARAMS', { code: 'CHATGPT_SUBSCRIPTION_ORIGIN_INVALID' })
  }
  if (parsed.host !== host || parsed.protocol !== `${protocol}:`) {
    throw new ApiError('INVALID_PARAMS', { code: 'CHATGPT_SUBSCRIPTION_ORIGIN_INVALID' })
  }
}

export const POST = apiHandler(async (request: NextRequest) => {
  const auth = await requireUserAuth()
  if (isErrorResponse(auth)) return auth
  assertSameOrigin(request)
  let body: unknown
  try {
    body = await request.json()
  } catch {
    throw new ApiError('INVALID_PARAMS', {
      code: 'BODY_PARSE_FAILED',
      field: 'body',
    })
  }
  if (!body || typeof body !== 'object' || Array.isArray(body) || !('action' in body)) {
    throw new ApiError('INVALID_PARAMS', {
      code: 'CHATGPT_SUBSCRIPTION_ACTION_REQUIRED',
      field: 'action',
    })
  }
  const action = (body as Record<string, unknown>).action
  const service = getChatGPTSubscriptionService()
  if (action === 'start') {
    return NextResponse.json(await service.start(auth.session.user.id))
  }
  if (action === 'cancel') {
    return NextResponse.json(await service.cancel(auth.session.user.id))
  }
  if (action === 'logout') {
    return NextResponse.json(await service.logout(auth.session.user.id))
  }
  if (action === 'configure') {
    const model = (body as Record<string, unknown>).model
    const reasoningEffort = (body as Record<string, unknown>).reasoningEffort
    if (
      typeof model !== 'string'
      || model.trim().length === 0
      || model !== model.trim()
      || typeof reasoningEffort !== 'string'
      || reasoningEffort.trim().length === 0
      || reasoningEffort !== reasoningEffort.trim()
    ) {
      throw new ApiError('INVALID_PARAMS', {
        code: 'CHATGPT_SUBSCRIPTION_SELECTION_REQUIRED',
        field: 'model',
      })
    }
    return NextResponse.json(await service.configure(auth.session.user.id, {
      model,
      reasoningEffort,
    }))
  }
  throw new ApiError('INVALID_PARAMS', {
    code: 'CHATGPT_SUBSCRIPTION_ACTION_INVALID',
    field: 'action',
  })
})

import { apiFetch } from '@/lib/api-fetch'
import { readClientApiError } from '@/lib/errors/client'

export const CHATGPT_SUBSCRIPTION_API_PATH = '/api/chatgpt-subscription'

export const CHATGPT_SUBSCRIPTION_STATUSES = [
  'disconnected',
  'pending',
  'connected',
  'error',
] as const

export type ChatGPTSubscriptionStatus = typeof CHATGPT_SUBSCRIPTION_STATUSES[number]
export type ChatGPTSubscriptionAction = 'start' | 'cancel' | 'logout'

export interface ChatGPTSubscriptionAccount {
  email?: string
  planType?: string
}

export interface ChatGPTSubscriptionPending {
  loginId: string
  verificationUrl: string
  userCode: string
}

export interface ChatGPTSubscriptionResponse {
  status: ChatGPTSubscriptionStatus
  account?: ChatGPTSubscriptionAccount
  pending?: ChatGPTSubscriptionPending
  error?: string
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function readOptionalString(
  record: Record<string, unknown>,
  key: string,
): string | undefined | null {
  if (!(key in record)) return undefined
  const value = record[key]
  if (value === null) return undefined
  return typeof value === 'string' ? value : null
}

function readAccount(value: unknown): ChatGPTSubscriptionAccount | undefined | null {
  if (value === undefined || value === null) return undefined
  if (!isRecord(value)) return null

  const account: ChatGPTSubscriptionAccount = {}
  const email = readOptionalString(value, 'email')
  const planType = readOptionalString(value, 'planType')
  if (email === null || planType === null) return null
  if (email !== undefined) account.email = email
  if (planType !== undefined) account.planType = planType
  return account
}

function readPending(value: unknown): ChatGPTSubscriptionPending | undefined | null {
  if (value === undefined || value === null) return undefined
  if (!isRecord(value)) return null

  const loginId = value.loginId
  const verificationUrl = value.verificationUrl
  const userCode = value.userCode
  if (
    typeof loginId !== 'string'
    || typeof verificationUrl !== 'string'
    || typeof userCode !== 'string'
    || loginId.trim().length === 0
    || verificationUrl.trim().length === 0
    || userCode.trim().length === 0
  ) {
    return null
  }
  return { loginId, verificationUrl, userCode }
}

/**
 * Validate and project the public subscription response. Only the fields in the
 * UI contract are copied, so credentials accidentally included by a server
 * regression are never exposed to callers of this client helper.
 */
export function parseChatGPTSubscriptionResponse(value: unknown): ChatGPTSubscriptionResponse | null {
  if (!isRecord(value)) return null
  const status = value.status
  if (!CHATGPT_SUBSCRIPTION_STATUSES.includes(status as ChatGPTSubscriptionStatus)) return null

  const response: ChatGPTSubscriptionResponse = {
    status: status as ChatGPTSubscriptionStatus,
  }
  const account = readAccount(value.account)
  const pending = readPending(value.pending)
  const error = readOptionalString(value, 'error')
  if (account === null || pending === null || error === null) return null
  if (status === 'pending' && pending === undefined) return null
  if (account !== undefined) response.account = account
  if (pending !== undefined) response.pending = pending
  if (error !== undefined) response.error = error
  return response
}

async function readSubscriptionResponse(response: Response): Promise<ChatGPTSubscriptionResponse> {
  if (!response.ok) throw await readClientApiError(response)
  const payload: unknown = await response.json().catch(() => null)
  const parsed = parseChatGPTSubscriptionResponse(payload)
  if (!parsed) throw new Error('CHATGPT_SUBSCRIPTION_RESPONSE_INVALID')
  return parsed
}

export async function getChatGPTSubscription(): Promise<ChatGPTSubscriptionResponse> {
  return readSubscriptionResponse(await apiFetch(CHATGPT_SUBSCRIPTION_API_PATH))
}

export async function postChatGPTSubscriptionAction(
  action: ChatGPTSubscriptionAction,
): Promise<ChatGPTSubscriptionResponse> {
  return readSubscriptionResponse(await apiFetch(CHATGPT_SUBSCRIPTION_API_PATH, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action }),
  }))
}

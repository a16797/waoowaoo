/**
 * The source used for Assistant model execution.
 *
 * This is deliberately a small application-level union rather than a Prisma
 * enum so that older database rows and forward-compatible migrations can be
 * handled with the same string validation used by the rest of preferences.
 */
export const ASSISTANT_BACKENDS = ['gateway', 'chatgpt'] as const

export type AssistantBackend = (typeof ASSISTANT_BACKENDS)[number]

export const DEFAULT_ASSISTANT_BACKEND: AssistantBackend = 'gateway'

export function isAssistantBackend(value: unknown): value is AssistantBackend {
  return value === 'gateway' || value === 'chatgpt'
}

/**
 * Read a persisted value defensively. Existing rows are migrated with the
 * gateway default, but treating an unexpected value as the default keeps a
 * malformed row from accidentally selecting a new execution path.
 */
export function readAssistantBackend(value: unknown): AssistantBackend {
  return isAssistantBackend(value) ? value : DEFAULT_ASSISTANT_BACKEND
}

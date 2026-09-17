import type { RuntimeModel } from '@/lib/codex-runtime/runtime-adapter'
import {
  isReasoningEffort,
  parseReasoningEffort,
  type ReasoningEffort,
} from '@/lib/ai-registry/reasoning-effort'
import { prisma } from '@/lib/prisma'

export type ChatGPTModelPreference = {
  readonly model: string | null
  readonly reasoningEffort: string | null
}

export type ChatGPTModelSelection = {
  readonly model: string
  readonly reasoningEffort: ReasoningEffort
}

export function visibleChatGPTModels(models: readonly RuntimeModel[]): readonly RuntimeModel[] {
  return models.filter((model) => !model.hidden)
}

function defaultModel(models: readonly RuntimeModel[]): RuntimeModel {
  const selected = visibleChatGPTModels(models).find((model) => model.isDefault)
  if (!selected) throw new Error('CHATGPT_SUBSCRIPTION_MODEL_UNAVAILABLE')
  return selected
}

function supportsEffort(model: RuntimeModel, effort: string | null): effort is ReasoningEffort {
  return isReasoningEffort(effort)
    && model.supportedReasoningEfforts.some((option) => option.reasoningEffort === effort)
}

export function resolveChatGPTModelSelection(
  models: readonly RuntimeModel[],
  preference: ChatGPTModelPreference,
): ChatGPTModelSelection {
  const fallback = defaultModel(models)
  const selected = visibleChatGPTModels(models).find((model) => model.model === preference.model) ?? fallback
  const reasoningEffort = selected.model === preference.model
    && supportsEffort(selected, preference.reasoningEffort)
    ? preference.reasoningEffort
    : parseReasoningEffort(
        selected.defaultReasoningEffort,
        `chatgpt:${selected.model}`,
      )
  if (!supportsEffort(selected, reasoningEffort)) {
    throw new Error(`CHATGPT_SUBSCRIPTION_REASONING_UNAVAILABLE:${selected.model}`)
  }
  return { model: selected.model, reasoningEffort }
}

export function validateChatGPTModelSelection(
  models: readonly RuntimeModel[],
  requested: { readonly model: string; readonly reasoningEffort: string },
): ChatGPTModelSelection {
  const selected = visibleChatGPTModels(models).find((model) => model.model === requested.model)
  if (!selected || !supportsEffort(selected, requested.reasoningEffort)) {
    throw new Error('CHATGPT_SUBSCRIPTION_SELECTION_INVALID')
  }
  return { model: selected.model, reasoningEffort: requested.reasoningEffort }
}

export async function readChatGPTModelPreferenceForUser(
  userId: string,
): Promise<ChatGPTModelPreference> {
  const preference = await prisma.userPreference.findUnique({
    where: { userId },
    select: {
      chatgptModel: true,
      chatgptReasoningEffort: true,
    },
  })
  return {
    model: preference?.chatgptModel ?? null,
    reasoningEffort: preference?.chatgptReasoningEffort ?? null,
  }
}

export async function writeChatGPTModelPreferenceForUser(
  userId: string,
  selection: ChatGPTModelSelection,
): Promise<void> {
  await prisma.userPreference.upsert({
    where: { userId },
    create: {
      userId,
      chatgptModel: selection.model,
      chatgptReasoningEffort: selection.reasoningEffort,
    },
    update: {
      chatgptModel: selection.model,
      chatgptReasoningEffort: selection.reasoningEffort,
    },
    select: { id: true },
  })
}

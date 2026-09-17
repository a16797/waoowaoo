import { prisma } from '@/lib/prisma'
import {
  DEFAULT_ASSISTANT_BACKEND,
  readAssistantBackend,
  type AssistantBackend,
} from '@/lib/assistant-backend'

export async function readAssistantBackendForUser(userId: string): Promise<AssistantBackend> {
  const preference = await prisma.userPreference.findUnique({
    where: { userId },
    select: { assistantBackend: true },
  })
  return readAssistantBackend(preference?.assistantBackend ?? DEFAULT_ASSISTANT_BACKEND)
}

export async function writeAssistantBackendForUser(
  userId: string,
  assistantBackend: AssistantBackend,
): Promise<void> {
  await prisma.userPreference.upsert({
    where: { userId },
    create: { userId, assistantBackend },
    update: { assistantBackend },
    select: { id: true },
  })
}

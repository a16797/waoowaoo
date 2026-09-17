import { lstat, mkdtemp, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { AssistantRuntimePersistence } from '@/lib/assistant-runtime/runtime-persistence'

const roots: string[] = []

async function exists(candidate: string): Promise<boolean> {
  try {
    await lstat(candidate)
    return true
  } catch {
    return false
  }
}

afterEach(async () => {
  await Promise.all(roots.splice(0).map(async (root) => await rm(root, { recursive: true, force: true })))
})

describe('AssistantRuntimePersistence credential scopes', () => {
  it('shares ChatGPT home by user and keeps it through project clear', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'wao-runtime-persistence-'))
    roots.push(root)
    const persistence = new AssistantRuntimePersistence({ hostRoot: root })
    const scope = { userId: 'user-1', projectId: 'project-a' }

    const materialization = await persistence.materialize(scope, 'user')
    const userHome = materialization.hostCodexHomeDirectory
    expect(path.dirname(userHome)).toBe(path.join(root, 'chatgpt-homes'))
    expect(userHome).not.toContain('project-a')
    expect(await exists(path.join(materialization.hostWorkspaceDirectory, '.agents', 'skills', 'script-development', 'SKILL.md'))).toBe(true)
    await writeFile(path.join(userHome, 'sentinel.txt'), 'keep')

    await persistence.clearScope(scope, 'user')

    expect(await exists(userHome)).toBe(true)
    expect(await exists(path.join(userHome, 'sentinel.txt'))).toBe(true)
    await persistence.destroyMaterialization(materialization)
    expect(await exists(materialization.hostWorkspaceDirectory)).toBe(false)
  })

  it('keeps gateway homes project-scoped and clears only that project home', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'wao-runtime-persistence-'))
    roots.push(root)
    const persistence = new AssistantRuntimePersistence({ hostRoot: root })
    const materialization = await persistence.materialize(
      { userId: 'user-1', projectId: 'project-a' },
      'project',
    )
    const projectHome = materialization.hostCodexHomeDirectory
    expect(path.dirname(projectHome)).toBe(path.join(root, 'codex-homes'))
    await writeFile(path.join(projectHome, 'sentinel.txt'), 'remove')

    await persistence.clearScope({ userId: 'user-1', projectId: 'project-a' }, 'project')

    expect(await exists(projectHome)).toBe(false)
    await persistence.destroyMaterialization(materialization)
  })
})

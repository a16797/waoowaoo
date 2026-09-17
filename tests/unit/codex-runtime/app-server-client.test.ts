import { describe, expect, it } from 'vitest'
import { CodexAppServerClient } from '@/lib/codex-runtime/app-server-client'
import type { RuntimeJsonObject } from '@/lib/codex-runtime/runtime-adapter'

function createFakeAppServerScript(): string {
  return [
    "const readline = require('node:readline');",
    "const rl = readline.createInterface({ input: process.stdin });",
    "function send(id, result) { process.stdout.write(JSON.stringify({ id, result }) + '\\n'); }",
    "function notify(method, params) { process.stdout.write(JSON.stringify({ method, params }) + '\\n'); }",
    "rl.on('line', (line) => {",
    "  const message = JSON.parse(line);",
    "  if (message.method === 'initialize') {",
    "    send(message.id, { userAgent: 'fake-codex', codexHome: '/fake/codex-home', platformFamily: 'fake', platformOs: 'fake' });",
    "  } else if (message.method === 'account/read') {",
    "    if (message.params.refreshToken !== true) process.exit(11);",
    "    send(message.id, { account: { type: 'chatgpt', email: 'tester@example.com', planType: 'plus' }, requiresOpenaiAuth: false });",
    "  } else if (message.method === 'account/login/start') {",
    "    if (message.params.type !== 'chatgptDeviceCode') process.exit(12);",
    "    notify('account/login/completed', { loginId: 'login-1', success: true, error: null });",
    "    notify('account/updated', { authMode: 'chatgpt', planType: 'plus' });",
    "    send(message.id, { type: 'chatgptDeviceCode', loginId: 'login-1', verificationUrl: 'https://auth.openai.com/codex/device', userCode: 'ABCD-1234' });",
    "  } else if (message.method === 'account/login/cancel') {",
    "    if (message.params.loginId !== 'login-1') process.exit(13);",
    "    send(message.id, { status: 'canceled' });",
    "  } else if (message.method === 'account/logout') {",
    "    send(message.id, {});",
    "  } else if (message.method === 'model/list') {",
    "    if (message.params.cursor !== 'previous' || message.params.limit !== 50 || message.params.includeHidden !== null) process.exit(14);",
    "    send(message.id, { data: [{ id: 'model-1', model: 'gpt-5.6-sol', upgrade: null, upgradeInfo: null, availabilityNux: null, displayName: 'GPT 5.6 Sol', description: 'test model', hidden: false, supportedReasoningEfforts: [{ reasoningEffort: 'medium', description: 'Balanced' }], defaultReasoningEffort: 'medium', inputModalities: ['text'], supportsPersonality: true, additionalSpeedTiers: [], serviceTiers: [{ id: 'default', name: 'Default', description: 'Default tier' }], defaultServiceTier: 'default', isDefault: true }], nextCursor: null });",
    "  }",
    "});",
  ].join('\n')
}

function createClient(): CodexAppServerClient {
  return new CodexAppServerClient({
    cwd: process.cwd(),
    clientInfo: {
      name: 'codex-runtime-protocol-test',
      title: 'Codex Runtime Protocol Test',
      version: '0.1.0',
    },
    command: process.execPath,
    args: ['-e', createFakeAppServerScript()],
  })
}

describe('Codex app-server account protocol', () => {
  it('exposes managed ChatGPT account and model methods and forwards account notifications', async () => {
    const client = createClient()
    const events: Array<{ method: string; params: RuntimeJsonObject }> = []
    const unsubscribe = client.subscribe((event) => {
      if (event.type === 'notification' && (
        event.method === 'account/login/completed' || event.method === 'account/updated'
      )) {
        events.push({ method: event.method, params: event.params })
      }
    })

    try {
      await client.initialize()
      const account = await client.readAccount({ refreshToken: true })
      expect(account).toEqual({
        account: { type: 'chatgpt', email: 'tester@example.com', planType: 'plus' },
        requiresOpenAiAuth: false,
      })

      const login = await client.startAccountLogin()
      expect(login).toEqual({
        type: 'chatgptDeviceCode',
        loginId: 'login-1',
        verificationUrl: 'https://auth.openai.com/codex/device',
        userCode: 'ABCD-1234',
      })
      expect(events).toEqual([
        {
          method: 'account/login/completed',
          params: { loginId: 'login-1', success: true, error: null },
        },
        {
          method: 'account/updated',
          params: { authMode: 'chatgpt', planType: 'plus' },
        },
      ])

      expect(await client.cancelAccountLogin({ loginId: 'login-1' })).toEqual({ status: 'canceled' })
      expect(await client.logoutAccount()).toBeUndefined()
      expect((await client.listModels({ cursor: 'previous', limit: 50, includeHidden: null })).data).toEqual([
        expect.objectContaining({
          id: 'model-1',
          model: 'gpt-5.6-sol',
          defaultReasoningEffort: 'medium',
          isDefault: true,
        }),
      ])
    } finally {
      unsubscribe()
      await client.shutdown()
    }
  })

  it('rejects an invalid model-list limit before sending a request', async () => {
    const client = createClient()
    try {
      await client.initialize()
      await expect(client.listModels({ limit: -1 })).rejects.toThrow('MODEL_LIST_LIMIT_OUT_OF_RANGE')
    } finally {
      await client.shutdown()
    }
  })
})

'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { AppIcon } from '@/components/ui/icons'
import { GlassButton, GlassSelect } from '@/components/ui/primitives'
import { useToast } from '@/contexts/ToastContext'
import {
  configureChatGPTSubscription,
  getChatGPTSubscription,
  postChatGPTSubscriptionAction,
  type ChatGPTSubscriptionAction,
  type ChatGPTSubscriptionResponse,
} from '@/lib/chatgpt-subscription/client'

const INITIAL_SUBSCRIPTION: ChatGPTSubscriptionResponse = { status: 'disconnected' }

const PUBLIC_ERROR_KEYS = {
  CHATGPT_SUBSCRIPTION_BUSY: 'errors.busy',
  CHATGPT_DEVICE_CODE_UNAVAILABLE: 'errors.deviceCodeUnavailable',
  CHATGPT_DEVICE_CODE_EXPIRED: 'errors.expired',
  CHATGPT_SUBSCRIPTION_LOGIN_FAILED: 'errors.loginFailed',
  CHATGPT_SUBSCRIPTION_SELECTION_INVALID: 'errors.selectionInvalid',
  CHATGPT_SUBSCRIPTION_NOT_CONNECTED: 'errors.notConnected',
  CHATGPT_SUBSCRIPTION_UNAVAILABLE: 'errors.unavailable',
} as const

export default function ChatGPTSubscriptionCard() {
  const t = useTranslations('profile.chatgptSubscription')
  const { showError, showToast } = useToast()
  const [subscription, setSubscription] = useState<ChatGPTSubscriptionResponse>(INITIAL_SUBSCRIPTION)
  const [loading, setLoading] = useState(true)
  const [pendingAction, setPendingAction] = useState<ChatGPTSubscriptionAction | null>(null)
  const [requestError, setRequestError] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const [draftModel, setDraftModel] = useState('')
  const [draftReasoningEffort, setDraftReasoningEffort] = useState('')
  const [savingConfiguration, setSavingConfiguration] = useState(false)
  const mountedRef = useRef(true)
  const displayError = useCallback((code: string | undefined) => {
    const key = code ? PUBLIC_ERROR_KEYS[code as keyof typeof PUBLIC_ERROR_KEYS] : undefined
    return key ? t(key) : t('unknownError')
  }, [t])
  const applySubscription = useCallback((next: ChatGPTSubscriptionResponse) => {
    setSubscription(next)
    if (next.status === 'connected' && next.selection) {
      setDraftModel(next.selection.model)
      setDraftReasoningEffort(next.selection.reasoningEffort)
    }
  }, [])

  const refresh = useCallback(async (silent = false) => {
    try {
      const next = await getChatGPTSubscription()
      if (!mountedRef.current) return
      applySubscription(next)
      setRequestError(next.status === 'error' ? displayError(next.error) : null)
    } catch (error) {
      if (!mountedRef.current) return
      if (!silent) {
        setSubscription({ status: 'error' })
        setRequestError(t('loadFailed'))
        showError(error, t('loadFailed'))
      }
    } finally {
      if (!silent && mountedRef.current) setLoading(false)
    }
  }, [applySubscription, displayError, showError, t])

  useEffect(() => {
    mountedRef.current = true
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Fetch the authenticated subscription snapshot after hydration.
    void refresh()
    return () => {
      mountedRef.current = false
    }
  }, [refresh])

  const loginId = subscription.pending?.loginId
  useEffect(() => {
    if (subscription.status !== 'pending' || !loginId) return
    const timer = window.setInterval(() => {
      void refresh(true)
    }, 2000)
    return () => window.clearInterval(timer)
  }, [loginId, refresh, subscription.status])

  const runAction = useCallback(async (action: ChatGPTSubscriptionAction) => {
    setPendingAction(action)
    setRequestError(null)
    try {
      const next = await postChatGPTSubscriptionAction(action)
      if (!mountedRef.current) return
      applySubscription(next)
      setRequestError(next.status === 'error' ? displayError(next.error) : null)
    } catch (error) {
      if (!mountedRef.current) return
      setRequestError(t(`${action}Failed`))
      showError(error, t(`${action}Failed`))
    } finally {
      if (mountedRef.current) setPendingAction(null)
    }
  }, [applySubscription, displayError, showError, t])

  const handleCopy = useCallback(() => {
    const code = subscription.pending?.userCode
    if (!code) return
    if (!navigator.clipboard) {
      showToast(t('copyFailed'), 'error')
      return
    }
    void navigator.clipboard.writeText(code).then(() => {
      if (!mountedRef.current) return
      setCopied(true)
      showToast(t('copied'), 'success')
      window.setTimeout(() => {
        if (mountedRef.current) setCopied(false)
      }, 2000)
    }).catch(() => {
      if (mountedRef.current) showToast(t('copyFailed'), 'error')
    })
  }, [showToast, subscription.pending?.userCode, t])

  const handleOpenVerification = useCallback(() => {
    const verificationUrl = subscription.pending?.verificationUrl
    if (!verificationUrl) return
    try {
      const url = new URL(verificationUrl)
      if (url.protocol !== 'https:') throw new Error('CHATGPT_SUBSCRIPTION_VERIFICATION_URL_INVALID')
      const popup = window.open(url.toString(), '_blank', 'noopener,noreferrer')
      if (!popup) showToast(t('popupBlocked'), 'warning')
    } catch {
      showToast(t('verificationUrlInvalid'), 'error')
    }
  }, [showToast, subscription.pending?.verificationUrl, t])

  const availableModels = useMemo(() => subscription.models ?? [], [subscription.models])
  const selectedModel = useMemo(
    () => availableModels.find((model) => model.model === draftModel),
    [availableModels, draftModel],
  )
  const modelOptions = useMemo(
    () => availableModels.map((model) => ({
      value: model.model,
      label: model.displayName,
      searchText: `${model.displayName} ${model.model}`,
    })),
    [availableModels],
  )
  const reasoningOptions = useMemo(
    () => (selectedModel?.supportedReasoningEfforts ?? []).map((option) => ({
      value: option.reasoningEffort,
      label: option.description
        ? `${option.reasoningEffort} — ${option.description}`
        : option.reasoningEffort,
      searchText: `${option.reasoningEffort} ${option.description}`,
    })),
    [selectedModel],
  )
  const configurationChanged = subscription.selection?.model !== draftModel
    || subscription.selection?.reasoningEffort !== draftReasoningEffort

  const handleModelChange = useCallback((model: string) => {
    setDraftModel(model)
    const next = availableModels.find((candidate) => candidate.model === model)
    setDraftReasoningEffort(next?.defaultReasoningEffort ?? '')
  }, [availableModels])

  const handleSaveConfiguration = useCallback(async () => {
    if (!draftModel || !draftReasoningEffort) return
    setSavingConfiguration(true)
    setRequestError(null)
    try {
      const next = await configureChatGPTSubscription({
        model: draftModel,
        reasoningEffort: draftReasoningEffort,
      })
      if (!mountedRef.current) return
      if (next.status !== 'connected') {
        const message = displayError(next.error)
        setRequestError(message)
        showToast(message, 'error')
        return
      }
      applySubscription(next)
      showToast(t('configurationSaved'), 'success')
    } catch (error) {
      if (!mountedRef.current) return
      setRequestError(t('configureFailed'))
      showError(error, t('configureFailed'))
    } finally {
      if (mountedRef.current) setSavingConfiguration(false)
    }
  }, [applySubscription, displayError, draftModel, draftReasoningEffort, showError, showToast, t])

  const isBusy = pendingAction !== null || savingConfiguration
  const pending = subscription.status === 'pending' ? subscription.pending : undefined

  return (
    <section
      className="glass-surface-elevated overflow-hidden"
      data-testid="chatgpt-subscription-card"
    >
      <div className="flex items-start justify-between gap-4 border-b border-[var(--glass-stroke-base)] px-6 py-4">
        <div className="flex min-w-0 items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--glass-tone-soft)] text-[var(--glass-tone-info-fg)]">
            <AppIcon name="sparkles" className="h-5 w-5" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <h2 className="text-lg font-semibold text-[var(--glass-text-primary)]">{t('title')}</h2>
            <p className="mt-1 text-sm text-[var(--glass-text-secondary)]">{t('description')}</p>
          </div>
        </div>
        {subscription.status === 'connected' ? (
          <span className="glass-chip glass-chip-success flex shrink-0 items-center gap-1">
            <AppIcon name="check" className="h-4 w-4" aria-hidden="true" />
            {t('connected')}
          </span>
        ) : null}
      </div>

      <div className="space-y-4 px-6 py-5" aria-live="polite">
        {loading ? (
          <p className="text-sm text-[var(--glass-text-tertiary)]">{t('loading')}</p>
        ) : subscription.status === 'pending' && pending ? (
          <div className="space-y-4">
            <p className="text-sm text-[var(--glass-text-secondary)]">{t('pendingDescription')}</p>
            <div className="flex flex-wrap items-center gap-3">
              <code className="rounded-lg bg-[var(--glass-tone-soft)] px-3 py-2 font-mono text-base font-semibold tracking-wider text-[var(--glass-text-primary)]">
                {pending.userCode}
              </code>
              <GlassButton
                type="button"
                variant="secondary"
                size="sm"
                onClick={handleCopy}
                iconLeft={<AppIcon name={copied ? 'check' : 'copy'} className="h-4 w-4" aria-hidden="true" />}
              >
                {copied ? t('copied') : t('copyCode')}
              </GlassButton>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <GlassButton
                type="button"
                variant="primary"
                size="sm"
                onClick={handleOpenVerification}
                iconLeft={<AppIcon name="externalLink" className="h-4 w-4" aria-hidden="true" />}
              >
                {t('openVerification')}
              </GlassButton>
              <GlassButton
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => { void runAction('cancel') }}
                disabled={isBusy}
                loading={pendingAction === 'cancel'}
              >
                {t('cancel')}
              </GlassButton>
            </div>
          </div>
        ) : subscription.status === 'connected' ? (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="min-w-0 text-sm text-[var(--glass-text-secondary)]">
                <p className="truncate font-medium text-[var(--glass-text-primary)]">
                  {subscription.account?.email ?? t('accountUnknown')}
                </p>
                {subscription.account?.planType ? (
                  <p className="mt-1">{t('plan', { planType: subscription.account.planType })}</p>
                ) : null}
              </div>
              <GlassButton
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => { void runAction('logout') }}
                disabled={isBusy}
                loading={pendingAction === 'logout'}
                iconLeft={<AppIcon name="logout" className="h-4 w-4" aria-hidden="true" />}
              >
                {t('logout')}
              </GlassButton>
            </div>

            {availableModels.length > 0 && subscription.selection ? (
              <div className="border-t border-[var(--glass-stroke-base)] pt-5">
                <div className="grid gap-4 md:grid-cols-2">
                  <div className="min-w-0 space-y-2">
                    <span className="glass-field-label block">{t('modelLabel')}</span>
                    <GlassSelect
                      value={draftModel}
                      options={modelOptions}
                      onValueChange={handleModelChange}
                      ariaLabel={t('modelLabel')}
                      disabled={isBusy}
                      className="w-full"
                    />
                  </div>
                  <div className="min-w-0 space-y-2">
                    <span className="glass-field-label block">{t('reasoningLabel')}</span>
                    <GlassSelect
                      value={draftReasoningEffort}
                      options={reasoningOptions}
                      onValueChange={setDraftReasoningEffort}
                      ariaLabel={t('reasoningLabel')}
                      disabled={isBusy || reasoningOptions.length === 0}
                      className="w-full"
                    />
                  </div>
                </div>
                {selectedModel?.description ? (
                  <p className="mt-3 text-xs text-[var(--glass-text-tertiary)]">
                    {selectedModel.description}
                  </p>
                ) : null}
                <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                  <p className="text-xs text-[var(--glass-text-tertiary)]">{t('configurationHint')}</p>
                  <GlassButton
                    type="button"
                    variant="primary"
                    size="sm"
                    onClick={() => { void handleSaveConfiguration() }}
                    disabled={!configurationChanged || isBusy || !draftModel || !draftReasoningEffort}
                    loading={savingConfiguration}
                  >
                    {t('saveConfiguration')}
                  </GlassButton>
                </div>
              </div>
            ) : (
              <p className="border-t border-[var(--glass-stroke-base)] pt-4 text-sm text-[var(--glass-text-tertiary)]">
                {t('modelsUnavailable')}
              </p>
            )}
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-4">
            <p className="text-sm text-[var(--glass-text-secondary)]">
              {subscription.status === 'error'
                ? requestError ?? t('unknownError')
                : t('disconnectedDescription')}
            </p>
            <GlassButton
              type="button"
              variant="primary"
              size="sm"
              onClick={() => { void runAction('start') }}
              disabled={isBusy}
              loading={pendingAction === 'start'}
              iconLeft={<AppIcon name="link" className="h-4 w-4" aria-hidden="true" />}
            >
              {subscription.status === 'error' ? t('retry') : t('connect')}
            </GlassButton>
          </div>
        )}

        {requestError && subscription.status !== 'error' ? (
          <p className="text-sm text-[var(--glass-tone-danger-fg)]">{requestError}</p>
        ) : null}
      </div>
    </section>
  )
}

'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { AppIcon } from '@/components/ui/icons'
import { GlassButton } from '@/components/ui/primitives'
import { useToast } from '@/contexts/ToastContext'
import {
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
  const mountedRef = useRef(true)
  const displayError = useCallback((code: string | undefined) => {
    const key = code ? PUBLIC_ERROR_KEYS[code as keyof typeof PUBLIC_ERROR_KEYS] : undefined
    return key ? t(key) : t('unknownError')
  }, [t])

  const refresh = useCallback(async (silent = false) => {
    try {
      const next = await getChatGPTSubscription()
      if (!mountedRef.current) return
      setSubscription(next)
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
  }, [displayError, showError, t])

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
      setSubscription(next)
      setRequestError(next.status === 'error' ? displayError(next.error) : null)
    } catch (error) {
      if (!mountedRef.current) return
      setRequestError(t(`${action}Failed`))
      showError(error, t(`${action}Failed`))
    } finally {
      if (mountedRef.current) setPendingAction(null)
    }
  }, [displayError, showError, t])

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

  const isBusy = pendingAction !== null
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

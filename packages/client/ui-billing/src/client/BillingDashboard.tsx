/**
 * The dashboard panel: a centered modal over the shell overlay layer. It
 * mounts always (list-slot entries are always rendered) but draws nothing
 * while the shared store says closed; opening triggers a fresh snapshot read.
 */
import { useEffect, useState } from 'react'
import type { BillingSnapshot } from '@deepseek-ai/dsh-usage-billing/types'
import { IconCloseOutline16 } from '@deepseek-ai/dsh-client-ui-primitives'
import type { InjectFace, PropsLocale, PropsRuntime, PropsStore } from '@deepseek-ai/dsh-client-ui-slots'
import type { createBillingStore } from './stores.ts'
import css from './BillingDashboard.module.css'

/** Registration-side Remote face: read one snapshot. */
export interface BillingDashboardInjected {
  /** Fetch a current pricing + usage + billing snapshot from the host. */
  load: () => Promise<BillingSnapshot>
}

/** Composed props: overlay owner share (empty) + shared store + inject + locale. */
export type BillingDashboardProps =
  & PropsRuntime<'shell.overlay'>
  & PropsStore<ReturnType<typeof createBillingStore>>
  & InjectFace<BillingDashboardInjected>
  & PropsLocale<'billing'>

type ViewState =
  | { readonly status: 'loading' }
  | { readonly status: 'error' }
  | { readonly status: 'ready'; readonly snapshot: BillingSnapshot }

/** Format a whole-token count with thousands separators. */
function formatTokens(tokens: number): string {
  return Math.round(tokens).toLocaleString('zh-CN')
}

/** Format an RMB cost; small unit prices make sub-cent costs normal. */
function formatCost(cost: number): string {
  return `¥${cost.toFixed(4)}`
}

/** Format a `0..1` cache hit rate as a percentage. */
function formatPercent(rate: number): string {
  return `${(rate * 100).toFixed(1)}%`
}

/** Localize the pricing provenance. */
function pricingSourceLabel(
  snapshot: BillingSnapshot,
  t: (key: 'sourceLive' | 'sourceFallback') => string,
): string {
  return snapshot.pricing.source === 'live' ? t('sourceLive') : t('sourceFallback')
}

/** Render the usage-and-billing dashboard overlay. */
export function BillingDashboard({ useStore, actions, load, t }: BillingDashboardProps) {
  const open = useStore(s => s.open)
  const [request, setRequest] = useState(0)
  const [state, setState] = useState<ViewState>({ status: 'loading' })

  useEffect(() => {
    if (!open) return
    let current = true
    setState({ status: 'loading' })
    void load().then(
      (snapshot) => { if (current) setState({ status: 'ready', snapshot }) },
      () => { if (current) setState({ status: 'error' }) },
    )
    return () => { current = false }
  }, [open, load, request])

  if (!open) return null

  const retry = (): void => {
    setState({ status: 'loading' })
    setRequest(value => value + 1)
  }

  return (
    <div className={css.backdrop} role="presentation">
      <section className={css.panel} role="dialog" aria-label={t('title')}>
        <header className={css.header}>
          <h2 className={css.title}>{t('title')}</h2>
          <button type="button" className={css.close} aria-label={t('close')} onClick={() => { actions.close() }}>
            <IconCloseOutline16 aria-hidden="true" />
          </button>
        </header>

        {state.status === 'loading' ? <p className={css.status}>{t('loading')}</p> : null}
        {state.status === 'error' ? (
          <div className={css.failure}>
            <p role="alert">{t('error')}</p>
            <button type="button" onClick={retry}>{t('retry')}</button>
          </div>
        ) : null}
        {state.status === 'ready' ? (
          <div className={css.body}>
            <dl className={css.totals}>
              <div className={css.total}>
                <dt>{t('totalCost')}</dt>
                <dd>{formatCost(state.snapshot.totals.cost)}</dd>
              </div>
              <div className={css.total}>
                <dt>{t('totalRequests')}</dt>
                <dd>{formatTokens(state.snapshot.totals.requests)}</dd>
              </div>
              <div className={css.total}>
                <dt>{t('cacheHitRate')}</dt>
                <dd>{formatPercent(state.snapshot.totals.cacheHitRate)}</dd>
              </div>
            </dl>

            <h3 className={css.sectionTitle}>{t('tokenBreakdown')}</h3>
            <table className={css.tokenTable}>
              <thead>
                <tr>
                  <th>{t('category')}</th>
                  <th>{t('tokensColumn')}</th>
                  <th>{t('cost')}</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <th scope="row">{t('toolTokens')}</th>
                  <td>{formatTokens(state.snapshot.roles.tool.tokens)}</td>
                  <td>{formatCost(state.snapshot.roles.tool.cost)}</td>
                </tr>
                <tr>
                  <th scope="row">{t('assistantTokens')}</th>
                  <td>{formatTokens(state.snapshot.roles.assistant.tokens)}</td>
                  <td>{formatCost(state.snapshot.roles.assistant.cost)}</td>
                </tr>
                <tr>
                  <th scope="row">{t('userTokens')}</th>
                  <td>{formatTokens(state.snapshot.roles.user.tokens)}</td>
                  <td>{formatCost(state.snapshot.roles.user.cost)}</td>
                </tr>
                <tr className={css.totalRow}>
                  <th scope="row">{t('totalTokens')}</th>
                  <td>{formatTokens(state.snapshot.roles.total.tokens)}</td>
                  <td>{formatCost(state.snapshot.roles.total.cost)}</td>
                </tr>
              </tbody>
            </table>

            <div className={css.divider} role="separator" />

            <h3 className={css.sectionTitle}>{t('modelBilling')}</h3>
            {state.snapshot.models.length === 0 ? <p className={css.status}>{t('empty')}</p> : (
              <table className={css.table}>
                <thead>
                  <tr>
                    <th>{t('model')}</th>
                    <th>{t('requests')}</th>
                    <th>{t('inputTokens')}</th>
                    <th>{t('outputTokens')}</th>
                    <th>{t('cacheHitRate')}</th>
                    <th>{t('cost')}</th>
                  </tr>
                </thead>
                <tbody>
                  {state.snapshot.models.map(model => (
                    <tr key={model.model}>
                      <td className={css.model}>{model.model}</td>
                      <td>{formatTokens(model.usage.requests)}</td>
                      <td>{formatTokens(model.usage.inputTokens + model.usage.cacheReadTokens)}</td>
                      <td>{formatTokens(model.usage.outputTokens)}</td>
                      <td>{formatPercent(model.cacheHitRate)}</td>
                      <td>{formatCost(model.cost)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            <footer className={css.meta}>
              <span>{t('pricingSource')}: {pricingSourceLabel(state.snapshot, t)}</span>
              {state.snapshot.pricing.fetchedAt !== null ? (
                <span>{t('fetchedAt')}: {new Date(state.snapshot.pricing.fetchedAt).toLocaleString('zh-CN')}</span>
              ) : null}
            </footer>
          </div>
        ) : null}
      </section>
    </div>
  )
}

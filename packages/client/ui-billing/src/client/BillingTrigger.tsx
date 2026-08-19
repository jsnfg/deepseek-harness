/**
 * The sidebar footer action that opens the dashboard. Geometry and hover
 * chrome mirror the settings trigger so the two foot rows share one left
 * anchor and interaction feel: a 42px row in the wide column, a 36px circle
 * in the collapsed rail, and the same hover fill.
 */
import { IconDataOutline16 } from '@deepseek-ai/dsh-client-ui-primitives'
import clsx from 'clsx'
import type { PropsLocale, PropsRuntime, PropsStore } from '@deepseek-ai/dsh-client-ui-slots'
import type { createBillingStore } from './stores.ts'
import css from './BillingTrigger.module.css'

/** Composed props: sidebar footer owner share + the shared viewing store + locale. */
export type BillingTriggerProps =
  & PropsRuntime<'sidebar.footer.action'>
  & PropsStore<ReturnType<typeof createBillingStore>>
  & PropsLocale<'billing'>

/** Render the dashboard trigger in the sidebar footer. */
export function BillingTrigger({ wide, useStore, actions, t }: BillingTriggerProps) {
  const open = useStore(s => s.open)
  return (
    <button
      type="button"
      className={clsx(css.trigger, !wide && css.rail)}
      aria-haspopup="dialog"
      aria-expanded={open}
      aria-label={t('open')}
      onClick={() => { actions.open() }}
    >
      <IconDataOutline16 size={wide ? 16 : 18} aria-hidden="true" />
      {wide ? <span className={css.triggerLabel}>{t('title')}</span> : null}
    </button>
  )
}

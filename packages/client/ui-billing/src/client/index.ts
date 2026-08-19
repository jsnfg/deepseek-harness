/**
 * Usage-billing dashboard plugin, browser half. Self-contained: it mounts the
 * `usageBilling` Remote contribution itself (so it needs no host-side
 * `api-remotes` wiring), then registers a trigger in the sidebar footer
 * (`sidebar.footer.action`) and an overlay panel (`shell.overlay`) over one
 * shared viewing store. Both target slots are declared by other plugins whose
 * activation order is unconstrained, so each registration waits on its
 * declaration through `slots.inject()`.
 */
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type { ClientContext } from '@deepseek-ai/dsh-client-runtime/client'
import type {} from '@deepseek-ai/dsh-client-ui-layout/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar/client'
// The generated Remote contribution this plugin mounts, plus its namespace
// merge (types `ctx.remote.usageBilling`) and wire vocabulary.
import usageBillingRemote from '@deepseek-ai/dsh-usage-billing/remote'
import type {} from '@deepseek-ai/dsh-usage-billing/remote'
import { BillingDashboard, type BillingDashboardInjected } from './BillingDashboard.tsx'
import { BillingTrigger } from './BillingTrigger.tsx'
import { createBillingStore } from './stores.ts'
import { en, zh, type BillingKey } from './locales.ts'

export type { BillingDashboardInjected, BillingDashboardProps } from './BillingDashboard.tsx'
export type { BillingTriggerProps } from './BillingTrigger.tsx'
export type { BillingKey } from './locales.ts'

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface LocaleNamespaceMap {
    /** Usage-and-billing dashboard copy. */
    billing: BillingKey
  }
}

/** Dictionary namespace owned by this plugin. */
export const NS = 'billing'

/** Services required by the registrations and the mounted Remote face. */
export const inject = ['slots', 'locale', 'remote']

/**
 * Mount the usageBilling Remote, then register the sidebar trigger and the
 * overlay panel.
 * @param ctx - client root context.
 * @returns the Remote-mount disposer, so the namespace unmounts with this plugin.
 */
export async function apply(ctx: ClientContext): Promise<() => Promise<void>> {
  const unmount = await ctx.remote.$mount(usageBillingRemote)
  ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'ui-billing: dictionaries')

  // One shared handle so the trigger's open write and the panel's read land on
  // the same instance (both slots are root-scope).
  const store = createBillingStore()

  const load: BillingDashboardInjected['load'] = async () => {
    const result = await ctx.remote.usageBilling.snapshot()
    if (!result.ok) {
      throw new Error(`usageBilling.snapshot failed: ${result.error.code}: ${result.error.message}`)
    }
    return result.value
  }

  ctx.slots.inject('sidebar.footer.action', () => ctx.slots.register({
    name: 'sidebar.footer.action',
    id: 'billing',
    order: 10,
    store,
    locale: NS,
  }, BillingTrigger))

  ctx.slots.inject('shell.overlay', () => ctx.slots.register({
    name: 'shell.overlay',
    id: 'billing',
    order: 10,
    store,
    locale: NS,
    inject: (): BillingDashboardInjected => ({ load }),
  }, BillingDashboard))

  return unmount
}

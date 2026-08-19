// @vitest-environment jsdom
import { Context, Service } from '@deepseek-ai/cordis'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup } from '@testing-library/react'
import { LocaleRuntime } from '@deepseek-ai/dsh-client-locale/client'
import { SlotRegistry } from '@deepseek-ai/dsh-client-runtime/client'
import { resolveSlotLabel } from '@deepseek-ai/dsh-client-ui-slots'
import { usePinnedBrowserLanguages } from '@deepseek-ai/dsh-client-test-runtime'
import { apply, inject, NS } from '../src/client/index.ts'
import { BillingDashboard } from '../src/client/BillingDashboard.tsx'
import { BillingTrigger } from '../src/client/BillingTrigger.tsx'
import type { BillingDashboardInjected } from '../src/client/BillingDashboard.tsx'
import type { BillingSnapshot } from '@deepseek-ai/dsh-usage-billing/types'

usePinnedBrowserLanguages('zh-CN')
afterEach(cleanup)

const SNAPSHOT: BillingSnapshot = {
  pricing: { source: 'fallback', fetchedAt: null, models: [] },
  models: [],
  totals: { cost: 0, requests: 0, inputTokens: 0, cacheReadTokens: 0, outputTokens: 0, cacheHitRate: 0 },
  roles: {
    user: { tokens: 0, cost: 0 },
    assistant: { tokens: 0, cost: 0 },
    tool: { tokens: 0, cost: 0 },
    total: { tokens: 0, cost: 0 },
  },
}

type SnapshotResult =
  | { readonly ok: true; readonly value: BillingSnapshot }
  | { readonly ok: false; readonly error: { readonly code: string; readonly message: string } }

async function bench() {
  const ctx = new Context()
  await ctx.plugin(SlotRegistry).await()
  const locale = new LocaleRuntime(ctx)
  ctx.provide('locale', locale)
  class RemoteService extends Service {
    $mount = vi.fn(async () => () => {})
    constructor(serviceCtx: Context) {
      super(serviceCtx, 'remote')
    }
  }
  const remote = new RemoteService(ctx)
  const snapshot = vi.fn<() => Promise<SnapshotResult>>().mockResolvedValue({ ok: true, value: SNAPSHOT })
  ctx.provide('remote.usageBilling', { snapshot })
  return { ctx, remote, slots: ctx.get('slots') as SlotRegistry, snapshot }
}

/** Declare the two host-owned list slots this plugin registers into. */
function declare(slots: SlotRegistry): () => void {
  return slots.register({
    name: 'root',
    children: {
      'sidebar.footer.action': { kind: 'list', scope: 'root' },
      'shell.overlay': { kind: 'list', scope: 'root' },
    },
  } as never, () => null)
}

describe('ui-billing browser plugin', () => {
  it('declares only the services used by the billing Remote contribution', () => {
    expect(inject).toEqual(['slots', 'locale', 'remote'])
  })

  it('mounts the usageBilling Remote contribution on apply', async () => {
    const b = await bench()
    declare(b.slots)
    await b.ctx.plugin({ inject: [...inject], apply }).await()
    expect(b.remote.$mount).toHaveBeenCalledOnce()
    await b.ctx.fiber.dispose()
  })

  it('registers the trigger and panel without reading the Remote eagerly', async () => {
    const b = await bench()
    declare(b.slots)
    await b.ctx.plugin({ inject: [...inject], apply }).await()

    const trigger = b.slots.entries('sidebar.footer.action')[0]!
    expect(trigger.component).toBe(BillingTrigger)
    expect(trigger.options).toMatchObject({ id: 'billing', order: 10 })
    expect(trigger.locale).toBe(NS)
    expect(resolveSlotLabel(trigger.options.label)).toBe(undefined)

    const panel = b.slots.entries('shell.overlay')[0]!
    expect(panel.component).toBe(BillingDashboard)
    expect(b.snapshot).not.toHaveBeenCalled()

    const injected = (panel.inject as unknown as () => BillingDashboardInjected)()
    await expect(injected.load()).resolves.toEqual(SNAPSHOT)
    expect(b.snapshot).toHaveBeenCalledOnce()

    b.snapshot.mockResolvedValueOnce({ ok: false, error: { code: 'REMOTE_ERROR', message: 'unavailable' } })
    await expect(injected.load()).rejects.toThrow('usageBilling.snapshot failed: REMOTE_ERROR: unavailable')
    await b.ctx.fiber.dispose()
  })

  it('mounts only after the host declarations arrive and collapses with them', async () => {
    const b = await bench()
    const fiber = b.ctx.plugin({ inject: [...inject], apply })
    await fiber.await()
    expect(b.slots.entries('shell.overlay')).toHaveLength(0)

    const stop = declare(b.slots)
    await vi.waitFor(() => { expect(b.slots.entries('shell.overlay')).toHaveLength(1) })
    expect(b.slots.entries('sidebar.footer.action')).toHaveLength(1)

    stop()
    expect(b.slots.entries('shell.overlay')).toHaveLength(0)
    expect(b.slots.entries('sidebar.footer.action')).toHaveLength(0)

    await fiber.dispose()
    await b.ctx.fiber.dispose()
  })
})

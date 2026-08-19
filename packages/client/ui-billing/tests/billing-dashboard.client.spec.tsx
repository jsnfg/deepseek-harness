// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import type { BillingSnapshot } from '@deepseek-ai/dsh-usage-billing/types'
import { zh as commonZh } from '@deepseek-ai/dsh-client-locale/src/locales/zh.ts'
import { makeTranslate } from '@deepseek-ai/dsh-client-test-runtime'
import { BillingDashboard, type BillingDashboardProps } from '../src/client/BillingDashboard.tsx'
import { zh } from '../src/client/locales.ts'
import { createBillingStore } from '../src/client/stores.ts'

afterEach(cleanup)

const t = makeTranslate(zh, commonZh) as BillingDashboardProps['t']

const SNAPSHOT: BillingSnapshot = {
  pricing: {
    source: 'live',
    fetchedAt: 1_700_000_000_000,
    models: [{ model: 'deepseek-v4-flash', inputCacheHit: 0.05, inputCacheMiss: 1.5, output: 4.5 }],
  },
  models: [{
    model: 'deepseek-v4-flash',
    usage: { model: 'deepseek-v4-flash', requests: 2, inputTokens: 1000, cacheReadTokens: 3000, outputTokens: 500 },
    cost: 0.0039,
    cacheHitRate: 0.75,
  }],
  totals: { cost: 0.0039, requests: 2, inputTokens: 1000, cacheReadTokens: 3000, outputTokens: 500, cacheHitRate: 0.75 },
  roles: {
    user: { tokens: 110, cost: 0.0005 },
    assistant: { tokens: 220, cost: 0.001 },
    tool: { tokens: 33, cost: 0.0002 },
    total: { tokens: 363, cost: 0.0017 },
  },
}

interface RenderOptions {
  open?: boolean
  load?: BillingDashboardProps['load']
}

function renderDashboard(options: RenderOptions = {}) {
  const store = createBillingStore().create()
  if (options.open === true) store.actions.open()
  const useStore: BillingDashboardProps['useStore'] = sel => sel(store.getSnapshot())
  const load = options.load ?? vi.fn<BillingDashboardProps['load']>().mockResolvedValue(SNAPSHOT)
  render(<BillingDashboard {...({ useStore, actions: store.actions, load, t } as BillingDashboardProps)} />)
  return { store, load }
}

describe('BillingDashboard', () => {
  it('renders nothing while the shared store says closed', () => {
    renderDashboard({ open: false })
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('loads and renders totals plus per-model rows once opened', async () => {
    renderDashboard({ open: true })
    expect(await screen.findByRole('dialog')).toBeTruthy()
    expect((await screen.findAllByText('¥0.0039')).length).toBeGreaterThan(0)
    expect(screen.getByText('deepseek-v4-flash')).toBeTruthy()
    expect(screen.getAllByText('75.0%').length).toBeGreaterThan(0)
    expect(screen.getByText(/实时/)).toBeTruthy()
  })

  it('shows the per-role table with tokens and attributed costs', async () => {
    renderDashboard({ open: true })
    expect(await screen.findByText('TOOL')).toBeTruthy()
    expect(screen.getByText('ASSISTANT')).toBeTruthy()
    expect(screen.getByText('USER')).toBeTruthy()
    expect(screen.getByText('总计')).toBeTruthy()
    expect(screen.getByText('363')).toBeTruthy()
    expect(screen.getByText('¥0.0017')).toBeTruthy()
    expect(screen.getByText('各模型计费')).toBeTruthy()
  })

  it('shows a retryable error surface when the load rejects', async () => {
    const load = vi.fn<BillingDashboardProps['load']>().mockRejectedValue(new Error('offline'))
    renderDashboard({ open: true, load })
    expect(await screen.findByRole('alert')).toBeTruthy()
    expect(load).toHaveBeenCalledOnce()
  })

  it('closes through the shared store close action', async () => {
    const { store } = renderDashboard({ open: true })
    const close = await screen.findByRole('button', { name: '关闭' })
    close.click()
    expect(store.getSnapshot().open).toBe(false)
  })
})

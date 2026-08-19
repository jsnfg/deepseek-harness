// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { zh as commonZh } from '@deepseek-ai/dsh-client-locale/src/locales/zh.ts'
import { makeTranslate } from '@deepseek-ai/dsh-client-test-runtime'
import { BillingTrigger, type BillingTriggerProps } from '../src/client/BillingTrigger.tsx'
import { zh } from '../src/client/locales.ts'
import { createBillingStore } from '../src/client/stores.ts'

afterEach(cleanup)

const t = makeTranslate(zh, commonZh) as BillingTriggerProps['t']

function renderTrigger(wide: boolean) {
  const store = createBillingStore().create()
  const useStore: BillingTriggerProps['useStore'] = sel => sel(store.getSnapshot())
  render(<BillingTrigger {...({ wide, useStore, actions: store.actions, t } as BillingTriggerProps)} />)
  return store
}

describe('BillingTrigger', () => {
  it('shows the label only when the sidebar is wide', () => {
    renderTrigger(true)
    expect(screen.getByRole('button', { name: '打开用量与计费仪表盘' })).toBeTruthy()
    expect(screen.getByText('用量与计费')).toBeTruthy()

    cleanup()
    renderTrigger(false)
    expect(screen.getByRole('button', { name: '打开用量与计费仪表盘' })).toBeTruthy()
    expect(screen.queryByText('用量与计费')).toBeNull()
  })

  it('opens the dashboard through the shared store on click', () => {
    const store = renderTrigger(true)
    screen.getByRole('button', { name: '打开用量与计费仪表盘' }).click()
    expect(store.getSnapshot().open).toBe(true)
  })
})

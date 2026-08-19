import { afterEach, describe, expect, it, vi } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { CallId, createAssistantMessage, createToolResultMessage, createUserMessage } from '@deepseek-ai/dsh-llm'
import SessionStore from '@deepseek-ai/dsh-session'
import type { Session } from '@deepseek-ai/dsh-session'
import TokenMeter from '@deepseek-ai/dsh-token-meter'
import UsageBillingService from '../src/index.ts'
import type { BillingSnapshot } from '../src/types.ts'

/** Compose the service over the real session store with no live fetch attempted. */
async function harness(): Promise<{ ctx: Context; session: Session; snapshot: () => Promise<BillingSnapshot> }> {
  const ctx = new Context()
  await ctx.plugin(SessionStore)
  await ctx.plugin(TokenMeter)
  await ctx.plugin(UsageBillingService, { refreshIntervalMs: 3_600_000 })
  const session = ctx.sessions.create()
  return { ctx, session, snapshot: () => ctx.usageBilling.snapshot() }
}

/** Append one completed step that reported usage for the given model. */
function appendUsage(
  session: Session,
  model: string,
  usage: { inputTokens: number; outputTokens: number; cacheReadTokens?: number },
): void {
  session.append('turn/start', { turn: 1 })
  session.append('step/start', { turn: 1, step: 1 })
  session.append('request/header', {
    header: { config: { provider: 'deepseek-official', model } },
    reason: 'initial',
  })
  session.append('assistant/message', {
    turn: 1,
    step: 1,
    message: createAssistantMessage({
      content: [],
      source: { provider: 'deepseek-official', model },
    }),
    usage: {
      inputTokens: usage.inputTokens,
      outputTokens: usage.outputTokens,
      ...(usage.cacheReadTokens === undefined ? {} : { cacheReadTokens: usage.cacheReadTokens }),
    },
  }, { surfaceOp: 'append' })
  session.append('step/end', { turn: 1, step: 1 })
  session.append('turn/end', { turn: 1, reason: { kind: 'completed' } })
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('UsageBillingService.snapshot', () => {
  it('prices usage against the fallback table when the live fetch fails', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new Error('offline'))))
    const { session, snapshot } = await harness()
    appendUsage(session, 'deepseek-v4-flash', { inputTokens: 1000, outputTokens: 500, cacheReadTokens: 3000 })

    const result = await snapshot()

    expect(result.pricing.source).toBe('fallback')
    expect(result.pricing.fetchedAt).toBeNull()
    expect(result.totals.requests).toBe(1)
    expect(result.totals.inputTokens).toBe(1000)
    expect(result.totals.cacheReadTokens).toBe(3000)
    expect(result.totals.outputTokens).toBe(500)
    expect(result.totals.cacheHitRate).toBeCloseTo(0.75)
    // 3000*0.05 + 1000*1.5 + 500*4.5, all over 1M tokens.
    expect(result.totals.cost).toBeCloseTo(0.0039)
  })

  it('uses the live table when the pricing page parses', async () => {
    const html = `<table><thead><tr><th>模型</th><th>输入（缓存命中）</th><th>输入（缓存未命中）</th><th>输出</th></tr></thead>
      <tbody><tr><td>deepseek-v4-flash</td><td>¥0.10</td><td>¥3.0</td><td>¥9.0</td></tr></tbody></table>`
    vi.stubGlobal('fetch', vi.fn(async () => new Response(html, { status: 200 })))
    const { session, snapshot } = await harness()
    appendUsage(session, 'deepseek-v4-flash', { inputTokens: 0, outputTokens: 1_000_000, cacheReadTokens: 0 })

    const result = await snapshot()

    expect(result.pricing.source).toBe('live')
    expect(result.pricing.fetchedAt).not.toBeNull()
    expect(result.totals.cost).toBeCloseTo(9)
  })

  it('reports usage with zero cost for a model with no pricing row', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new Error('offline'))))
    const { session, snapshot } = await harness()
    appendUsage(session, 'unlisted-model', { inputTokens: 100, outputTokens: 100 })

    const result = await snapshot()
    const row = result.models.find(model => model.model === 'unlisted-model')

    expect(row).toBeDefined()
    expect(row?.cost).toBe(0)
    expect(row?.usage.inputTokens).toBe(100)
  })

  it('never double counts a session across repeated snapshots', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new Error('offline'))))
    const { session, snapshot } = await harness()
    appendUsage(session, 'deepseek-v4-flash', { inputTokens: 2000, outputTokens: 0, cacheReadTokens: 0 })

    await snapshot()
    const second = await snapshot()

    expect(second.totals.requests).toBe(1)
    expect(second.totals.inputTokens).toBe(2000)
  })

  it('breaks down heuristic tokens and attributed costs by role', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new Error('offline'))))
    const { session, snapshot } = await harness()
    session.append('turn/start', { turn: 1 })
    session.append('step/start', { turn: 1, step: 1 })
    session.append('request/header', {
      header: { config: { provider: 'deepseek-official', model: 'deepseek-v4-flash' } },
      reason: 'initial',
    })
    session.append('user/message', createUserMessage({
      content: [{ type: 'text', text: 'hello' }],
      source: { kind: 'user' },
    }), { surfaceOp: 'append' })
    session.append('assistant/message', {
      turn: 1,
      step: 1,
      message: createAssistantMessage({
        content: [{ type: 'text', text: 'world' }],
        source: { provider: 'deepseek-official', model: 'deepseek-v4-flash' },
      }),
      usage: { inputTokens: 1000, outputTokens: 500, cacheReadTokens: 3000 },
    }, { surfaceOp: 'append' })
    session.append('tool/result', {
      turn: 1,
      step: 1,
      message: createToolResultMessage({ callId: CallId('c1'), content: [{ type: 'text', text: 'ok' }], isError: false }),
    }, { surfaceOp: 'append' })
    session.append('step/end', { turn: 1, step: 1 })
    session.append('turn/end', { turn: 1, reason: { kind: 'completed' } })

    const result = await snapshot()

    expect(result.roles.user.tokens).toBeGreaterThan(0)
    expect(result.roles.assistant.tokens).toBeGreaterThan(0)
    expect(result.roles.tool.tokens).toBeGreaterThan(0)
    expect(result.roles.total.tokens)
      .toBe(result.roles.user.tokens + result.roles.assistant.tokens + result.roles.tool.tokens)
    // Attribution: assistant carries the output cost; user and tool split the
    // input cost by their heuristic share; the accounts sum to the model cost.
    expect(result.roles.assistant.cost).toBeCloseTo(0.00225)
    expect(result.roles.user.cost).toBeGreaterThan(0)
    expect(result.roles.tool.cost).toBeGreaterThan(0)
    expect(result.roles.user.cost + result.roles.tool.cost).toBeCloseTo(0.00165)
    expect(result.roles.total.cost).toBeCloseTo(result.totals.cost)
  })
})

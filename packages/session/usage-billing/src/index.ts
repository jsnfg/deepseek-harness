/**
 * Cross-session DeepSeek usage aggregation and RMB cost: a read-only Remote
 * service that folds every live session's `assistant/message` usage into
 * per-model token totals (DISJOINT buckets — uncached input, cached input,
 * output), prices them against live or fallback DeepSeek rates, and returns a
 * dashboard snapshot with per-model cost, cache hit rate, and process totals.
 *
 * Usage is in-memory and observed by folding each live {@link Session}'s log
 * on demand; a session constructed from a replay/fork seed is folded from its
 * whole log on first read, so restored history is counted too, while a
 * per-session consumed-count cursor keeps repeated reads from double counting.
 * @module @deepseek-ai/dsh-usage-billing
 */

import { Context } from '@deepseek-ai/cordis'
import s from '@deepseek-ai/schemastery'
import type { Message, TokenUsage } from '@deepseek-ai/dsh-llm'
import { deriveEventMessage } from '@deepseek-ai/dsh-session'
import type { Session, SessionEvent } from '@deepseek-ai/dsh-session'
// Type-only: the ctx.tokenMeter merge, so the role-token estimator resolves.
import type {} from '@deepseek-ai/dsh-token-meter'
import { TypertRemoteService, Remote } from '@deepseek-ai/dsh-typert-protocol'
// Typert-generated ./typert and ./remote artifacts import Zod at runtime.
import type {} from 'zod'
import type {
  BillingSnapshot,
  BillingTotals,
  ModelBilling,
  ModelPricing,
  ModelUsage,
  PricingInfo,
  RoleBreakdown,
} from './types.ts'
import { DEFAULT_PRICING, PRICING_URL, fetchPricing } from './pricing.ts'

export type * from './types.ts'
export {
  DEFAULT_PRICING,
  PRICING_URL,
  fetchPricing,
  parsePricingHtml,
} from './pricing.ts'

/** One million — the pricing page's per-token unit. */
const TOKENS_PER_MILLION = 1_000_000

/** Default live-refresh period. */
const DEFAULT_REFRESH_INTERVAL_MS = 60 * 60 * 1000
/** Upper bound on the refresh period so a misconfiguration fails fast. */
const MAX_REFRESH_INTERVAL_MS = 7 * 24 * 60 * 60 * 1000

/** Deployment-varying pricing source and refresh cadence. */
export interface Config {
  /** Pricing page URL; defaults to the zh-CN DeepSeek pricing page. */
  pricingUrl?: string
  /** Minimum ms between live fetches; defaults to one hour. */
  refreshIntervalMs?: number
}

declare module '@deepseek-ai/cordis' {
  interface Context {
    usageBilling: UsageBillingService
  }
}

/** Mutable per-model accumulation cell. */
interface MutableUsage extends ModelUsage {}

/** Mutable per-role token accumulation cell. */
interface MutableRoleTokens {
  user: number
  assistant: number
  tool: number
}

/** Mutable per-role cost accumulation cell. */
interface MutableRoleCosts {
  user: number
  assistant: number
  tool: number
}

/** Per-session fold cursor: consumed event count and the current request model. */
interface FoldState {
  consumed: number
  model: string | undefined
}

/** Validate the refresh period at the configuration boundary. */
function resolveRefreshIntervalMs(value: number | undefined): number {
  const interval = value ?? DEFAULT_REFRESH_INTERVAL_MS
  if (!Number.isSafeInteger(interval) || interval < 1 || interval > MAX_REFRESH_INTERVAL_MS) {
    throw new TypeError(
      `usage-billing: refreshIntervalMs must be a positive safe integer <= ${MAX_REFRESH_INTERVAL_MS}, got ${String(value)}`,
    )
  }
  return interval
}

/** Price one token count at a ¥/1M rate. */
function tokensToCost(tokens: number, pricePerMillion: number): number {
  return (tokens / TOKENS_PER_MILLION) * pricePerMillion
}

/** Cached-input share of total input, `0..1`; `0` when no input was reported. */
function cacheHitRate(inputTokens: number, cacheReadTokens: number): number {
  const total = inputTokens + cacheReadTokens
  return total === 0 ? 0 : cacheReadTokens / total
}

/**
 * Read-only usage-and-billing Remote. Registers as `ctx.usageBilling` and
 * exposes one endpoint, `usageBilling/snapshot`, to the web client.
 */
export class UsageBillingService extends TypertRemoteService {
  static inject = ['sessions', 'tokenMeter']

  /** Loader validation for the pricing URL and refresh cadence. */
  static Config: s<Config> = s.object({
    pricingUrl: s.string().default(PRICING_URL),
    refreshIntervalMs: s.number().step(1).min(1).max(MAX_REFRESH_INTERVAL_MS).default(DEFAULT_REFRESH_INTERVAL_MS),
  })

  private readonly pricingUrl: string
  private readonly refreshIntervalMs: number
  private readonly foldStates = new WeakMap<Session, FoldState>()
  private readonly usage = new Map<string, MutableUsage>()
  private readonly roleTokens = new Map<string, MutableRoleTokens>()
  private liveModels: readonly ModelPricing[] | null = null
  private fetchedAt: number | null = null
  private lastAttempt = 0
  private refreshInFlight: Promise<void> | null = null

  /**
   * @param ctx - host context carrying the session store.
   * @param config - pricing URL and refresh cadence.
   */
  constructor(ctx: Context, config: Config = {}) {
    super(ctx, 'usageBilling')
    this.pricingUrl = config.pricingUrl ?? PRICING_URL
    this.refreshIntervalMs = resolveRefreshIntervalMs(config.refreshIntervalMs)
  }

  /**
   * Produce the dashboard snapshot: fold usage from every live session,
   * refresh live pricing when stale, and compute per-model cost, cache hit
   * rate, and process totals. Missing pricing for an observed model prices its
   * usage at zero and still reports the usage, so an unrecognized model never
   * hides its token counts.
   * @returns pricing provenance plus per-model billing and totals.
   */
  @Remote('snapshot')
  async snapshot(): Promise<BillingSnapshot> {
    this.foldAll()
    await this.ensurePricing()
    const models = this.liveModels ?? DEFAULT_PRICING
    const billing = this.computeBilling(models)
    return {
      pricing: this.pricingInfo(models),
      ...billing,
      roles: this.rolesOf(billing.costs),
    }
  }

  /** Fold every live session up to its current durable tail. */
  private foldAll(): void {
    for (const session of this.ctx.sessions.list()) this.foldSession(session)
  }

  /** Catch one session's fold up to its current tail, without re-reading events. */
  private foldSession(session: Session): void {
    let state = this.foldStates.get(session)
    if (state === undefined) {
      state = { consumed: 0, model: undefined }
      this.foldStates.set(session, state)
    }
    const events = session.events
    while (state.consumed < events.length) {
      const event = events[state.consumed]
      // Contiguous session seqs index the log, but the count guard stays cheap.
      if (event === undefined) break
      this.foldEvent(state, event)
      state.consumed += 1
    }
  }

  /** Apply one durable event to the fold: track the request model, accumulate usage. */
  private foldEvent(state: FoldState, event: SessionEvent): void {
    switch (event.type) {
      case 'request/header':
        state.model = event.data.header.config.model
        break
      case 'assistant/message':
        if (event.data.usage !== undefined) this.addUsage(state.model ?? 'unknown', event.data.usage)
        break
      default:
        break
    }
    const message = deriveEventMessage(event)
    if (message !== null) this.addRoleTokens(state.model ?? 'unknown', message)
  }

  /** Accumulate one derived surface message into its model's role bucket. */
  private addRoleTokens(model: string, message: Message): void {
    const tokens = this.ctx.tokenMeter.estimateMessage(message)
    const cell = this.roleTokens.get(model) ?? { user: 0, assistant: 0, tool: 0 }
    if (message.source.kind === 'tool') cell.tool += tokens
    else if (message.role === 'assistant') cell.assistant += tokens
    else cell.user += tokens
    this.roleTokens.set(model, cell)
  }

  /** Project the accumulated role buckets plus attributed costs into the wire breakdown. */
  private rolesOf(costs: MutableRoleCosts): RoleBreakdown {
    const tokens = { user: 0, assistant: 0, tool: 0 }
    for (const cell of this.roleTokens.values()) {
      tokens.user += cell.user
      tokens.assistant += cell.assistant
      tokens.tool += cell.tool
    }
    return {
      user: { tokens: tokens.user, cost: costs.user },
      assistant: { tokens: tokens.assistant, cost: costs.assistant },
      tool: { tokens: tokens.tool, cost: costs.tool },
      total: {
        tokens: tokens.user + tokens.assistant + tokens.tool,
        cost: costs.user + costs.assistant + costs.tool,
      },
    }
  }

  /** Accumulate one usage report into its model's cell. */
  private addUsage(model: string, usage: TokenUsage): void {
    const existing = this.usage.get(model)
    if (existing === undefined) {
      this.usage.set(model, {
        model,
        requests: 1,
        inputTokens: usage.inputTokens,
        cacheReadTokens: usage.cacheReadTokens ?? 0,
        outputTokens: usage.outputTokens,
      })
      return
    }
    existing.requests += 1
    existing.inputTokens += usage.inputTokens
    existing.cacheReadTokens += usage.cacheReadTokens ?? 0
    existing.outputTokens += usage.outputTokens
  }

  /** Refresh live pricing when the current table is older than the cadence. */
  private async ensurePricing(): Promise<void> {
    if (this.liveModels !== null && Date.now() - this.lastAttempt < this.refreshIntervalMs) return
    if (this.refreshInFlight !== null) return this.refreshInFlight
    this.refreshInFlight = this.refresh()
    try {
      await this.refreshInFlight
    } finally {
      this.refreshInFlight = null
    }
  }

  /** Attempt one live fetch; a failure leaves the fallback table in effect. */
  private async refresh(): Promise<void> {
    this.lastAttempt = Date.now()
    try {
      const models = await fetchPricing(this.pricingUrl)
      this.liveModels = models
      this.fetchedAt = Date.now()
    } catch (error) {
      this.ctx.logger.warn(`usage-billing: live pricing unavailable, keeping fallback: ${String(error)}`)
    }
  }

  /** Price provenance for the applied table. */
  private pricingInfo(models: readonly ModelPricing[]): PricingInfo {
    return {
      source: this.liveModels === null ? 'fallback' : 'live',
      fetchedAt: this.fetchedAt,
      models: [...models],
    }
  }

  /** Price every observed model and sum the process totals and role costs. */
  private computeBilling(models: readonly ModelPricing[]): {
    models: readonly ModelBilling[]
    totals: BillingTotals
    costs: MutableRoleCosts
  } {
    const priceByModel = new Map(models.map(model => [model.model, model]))
    const billed: ModelBilling[] = []
    const costs: MutableRoleCosts = { user: 0, assistant: 0, tool: 0 }
    let cost = 0
    let requests = 0
    let inputTokens = 0
    let cacheReadTokens = 0
    let outputTokens = 0

    for (const usage of [...this.usage.values()].sort((a, b) => a.model.localeCompare(b.model))) {
      const price = priceByModel.get(usage.model)
      const inputCost = price === undefined
        ? 0
        : tokensToCost(usage.cacheReadTokens, price.inputCacheHit)
          + tokensToCost(usage.inputTokens, price.inputCacheMiss)
      const outputCost = price === undefined ? 0 : tokensToCost(usage.outputTokens, price.output)
      const modelCost = inputCost + outputCost
      this.attributeRoleCost(usage.model, inputCost, outputCost, costs)
      billed.push({
        model: usage.model,
        usage: { ...usage },
        cost: modelCost,
        cacheHitRate: cacheHitRate(usage.inputTokens, usage.cacheReadTokens),
      })
      cost += modelCost
      requests += usage.requests
      inputTokens += usage.inputTokens
      cacheReadTokens += usage.cacheReadTokens
      outputTokens += usage.outputTokens
    }

    return {
      models: billed,
      totals: {
        cost,
        requests,
        inputTokens,
        cacheReadTokens,
        outputTokens,
        cacheHitRate: cacheHitRate(inputTokens, cacheReadTokens),
      },
      costs,
    }
  }

  /**
   * Attribute one model's provider costs to the three roles: output cost goes
   * to `assistant`; input cost is split between `user` and `tool` by their
   * heuristic token share, falling back to `user` when no user/tool content was
   * estimated (system prompt, history, and tool schemas then carry the input
   * cost). The three attributed costs always sum to the model cost.
   */
  private attributeRoleCost(model: string, inputCost: number, outputCost: number, costs: MutableRoleCosts): void {
    costs.assistant += outputCost
    const roleTokens = this.roleTokens.get(model)
    const userTokens = roleTokens?.user ?? 0
    const toolTokens = roleTokens?.tool ?? 0
    const inputShare = userTokens + toolTokens
    if (inputShare > 0) {
      costs.user += inputCost * (userTokens / inputShare)
      costs.tool += inputCost * (toolTokens / inputShare)
    } else {
      costs.user += inputCost
    }
  }
}

export default UsageBillingService

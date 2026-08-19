/**
 * Wire vocabulary for the usage-billing Remote. All prices are Renminbi (¥)
 * per one million tokens, matching the DeepSeek pricing page unit. Token
 * counts follow the harness {@link TokenUsage} convention: DISJOINT buckets —
 * `inputTokens` is uncached input (cache miss), `cacheReadTokens` is cached
 * input (cache hit).
 * @module @deepseek-ai/dsh-usage-billing/types
 */

/** Three RMB rates that price one model's token buckets. */
export interface PricingTier {
  /** ¥ per 1M cached input (prompt cache hit) tokens. */
  inputCacheHit: number
  /** ¥ per 1M uncached input (prompt cache miss) tokens. */
  inputCacheMiss: number
  /** ¥ per 1M output (completion, reasoning included) tokens. */
  output: number
}

/** One model's current pricing, as resolved by the live fetch or the fallback table. */
export interface ModelPricing extends PricingTier {
  /** Provider-owned model id (`deepseek-v4-flash`, …). */
  model: string
}

/** Provenance of the pricing table returned in a snapshot. */
export interface PricingInfo {
  /** `live` when the docs page was fetched and parsed; `fallback` otherwise. */
  source: 'live' | 'fallback'
  /** Epoch ms of the last successful live fetch, or null when never fetched. */
  fetchedAt: number | null
  /** Current per-model rates, in stable model order. */
  models: readonly ModelPricing[]
}

/** Accumulated disjoint token counts and request count for one model. */
export interface ModelUsage {
  /** Provider-owned model id. */
  model: string
  /** Completed assistant messages that reported usage. */
  requests: number
  /** Uncached input (prompt cache miss) tokens. */
  inputTokens: number
  /** Cached input (prompt cache hit) tokens. */
  cacheReadTokens: number
  /** Output (completion) tokens. */
  outputTokens: number
}

/** One model's usage paired with its RMB cost and cache hit rate. */
export interface ModelBilling {
  /** Provider-owned model id. */
  model: string
  /** Aggregated usage this process has observed. */
  usage: ModelUsage
  /** RMB cost over all observed requests for this model. */
  cost: number
  /** Cached-input share, `0..1`; `0` when the model reported no input tokens. */
  cacheHitRate: number
}

/** Whole-process totals across every model. */
export interface BillingTotals {
  /** Summed RMB cost. */
  cost: number
  /** Summed completed requests. */
  requests: number
  /** Summed uncached input tokens. */
  inputTokens: number
  /** Summed cached input tokens. */
  cacheReadTokens: number
  /** Summed output tokens. */
  outputTokens: number
  /** Aggregate cache hit rate, `0..1`. */
  cacheHitRate: number
}

/**
 * One role's heuristic token estimate and the RMB cost attributed to it.
 * Cost attribution is per model: the provider's input cost is split between
 * `user` and `tool` by their heuristic token share, and the output cost is
 * assigned to `assistant`, so the role accounts sum to the model cost.
 */
export interface RoleAccount {
  /** Estimated tokens, via the token-meter's fixed-density estimator. */
  tokens: number
  /** Attributed RMB cost. */
  cost: number
}

/** Per-role token and cost breakdown across every observed session. */
export interface RoleBreakdown {
  /** User-role content (prompts and injected context). */
  user: RoleAccount
  /** Assistant-role content (the model's replies). */
  assistant: RoleAccount
  /** Tool-result content. */
  tool: RoleAccount
  /** Sum of the three role accounts. */
  total: RoleAccount
}

/** The dashboard's one-shot read: pricing, per-model billing, and totals. */
export interface BillingSnapshot {
  pricing: PricingInfo
  models: readonly ModelBilling[]
  totals: BillingTotals
  /** Per-role token and attributed cost breakdown. */
  roles: RoleBreakdown
}

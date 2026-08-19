# @deepseek-ai/dsh-usage-billing

English | [中文](README.zh.md)

Read-only Remote over DeepSeek API usage and RMB cost. It folds every live session's `assistant/message` usage into per-model token totals, prices them against live or fallback DeepSeek rates, and returns a dashboard snapshot with per-model cost, cache hit rate, and process totals.

## Config

```yaml
- id: usage-billing
  name: '@deepseek-ai/dsh-usage-billing'
  config:
    pricingUrl: 'https://api-docs.deepseek.com/zh-cn/quick_start/pricing/'
    refreshIntervalMs: 3600000
```

| Key | Default | Meaning |
|---|---|---|
| `pricingUrl` | the zh-CN DeepSeek pricing page | Fetched for live rates. |
| `refreshIntervalMs` | `3600000` (one hour) | Minimum ms between live fetches; range `1..604800000`. |

## Semantics

Token counts use the harness `TokenUsage` convention — DISJOINT buckets: `inputTokens` is uncached input (prompt cache miss), `cacheReadTokens` is cached input (prompt cache hit), `outputTokens` is completion output. Cost for a model is

```text
cacheReadTokens × inputCacheHit + inputTokens × inputCacheMiss + outputTokens × output
```

all divided by one million (prices are ¥/1M tokens). Cache hit rate is `cacheReadTokens / (cacheReadTokens + inputTokens)`.

Usage is aggregated in memory by folding each live `Session`'s log on first read; a per-session consumed-count cursor keeps repeated reads from double counting, and a session constructed from a replay/fork seed is folded from its whole log, so restored history is counted too.

The snapshot also carries a per-role `roles` breakdown — `user`, `assistant`, `tool`, and their `total`, each with estimated `tokens` and an attributed `cost` (RMB). Tokens are estimated from each surface message through `ctx.tokenMeter.estimateMessage`, matching the token-meter's fixed-density heuristic; cost attribution assigns a model's output cost to `assistant` and splits its input cost between `user` and `tool` by their heuristic token share.

## Remote

- `usageBilling/snapshot` — returns `BillingSnapshot` (pricing provenance, per-model `ModelBilling[]`, and totals).

Pricing is fetched live on demand and cached for `refreshIntervalMs`. When the fetch or parse fails, the built-in `DEFAULT_PRICING` table is used and `pricing.source` reports `fallback`. An observed model with no pricing row is still reported with `cost: 0` so token counts never disappear.

## Model Experience

None, as the service folds already-logged session usage into a client-facing cost read model and registers nothing model-facing.

#### KV Cache effect

The service only reads the `assistant/message` usage that adapters already logged; it does not change the model's KV cache reuse.

## Known Limitations and Deferred Work

- Usage is process-local and resets on restart; historical logs are folded only for sessions that are live in this process.
- The live pricing page parser targets the current markdown-table shape; a redesign of the page falls back to `DEFAULT_PRICING` without error.

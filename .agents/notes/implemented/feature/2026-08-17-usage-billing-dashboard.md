# Agent Note: Usage-billing dashboard — live DeepSeek pricing and per-model RMB cost

Status: implemented

English | [中文](2026-08-17-usage-billing-dashboard.zh.md)

## Problem

The web GUI surfaces per-session token pressure (token-meter) but nowhere shows what a session has cost. A user wants one place that answers "how much have I spent, on which model, at what cache hit rate" in Renminbi, with rates that track the DeepSeek pricing page rather than a stale constant. No existing service aggregated `assistant/message` usage across sessions per model, and no client surface exposed pricing provenance.

## Decision

Two packages ship together. The host half, `@deepseek-ai/dsh-usage-billing`, is a `TypertRemoteService` under key `usageBilling` with one endpoint, `usageBilling/snapshot`. It folds every live `Session`'s log on demand (a `WeakMap` consumed-count cursor keeps repeated reads from double counting, and replay/fork seeds are folded from the whole log), accumulating `assistant/message` `usage` into per-model buckets keyed by the current `request/header` model. Buckets stay DISJOINT per the harness `TokenUsage` convention: `inputTokens` is cache miss, `cacheReadTokens` is cache hit, `outputTokens` is completion. Cost is `(cacheReadTokens × inputCacheHit + inputTokens × inputCacheMiss + outputTokens × output) / 1_000_000`; cache hit rate is `cacheReadTokens / (cacheReadTokens + inputTokens)`. Pricing is fetched from the DeepSeek pricing page on demand, cached for a configurable `refreshIntervalMs`, and falls back to a built-in `DEFAULT_PRICING` table (surfaced as `pricing.source === 'fallback'`). A model with no pricing row still reports its usage at `cost: 0`.

The client half, `@deepseek-ai/dsh-client-ui-billing`, registers a trigger into `sidebar.footer.action` and a modal into `shell.overlay` over one shared viewing store, and reads `usageBilling/snapshot` through the `api-remotes` client assembly. Both target slots are declared by other plugins, so each registration waits on its declaration through `slots.inject()`.

## Alternatives considered

- **Reuse `token-meter` for billing.** It prices a single session's request pressure, not cross-session totals, and has no pricing table or model-keyed aggregation; extending it would couple a compaction-side estimator to a billing surface.
- **Compute billing purely in the browser from session events.** The browser window holds only the visible event window, not every session's full log, and pricing fetch belongs on the host where network and credentials already live.
- **A full view column instead of a sidebar trigger plus overlay.** A new center column would require editing `ui-layout`'s frame slots and navigation state; the overlay plus footer trigger is purely additive over existing `list` slots and needs no owner edits.

## Consequences

The dashboard is read-only and snapshots on open rather than streaming live usage, and its accumulation is process-local (reset on restart; only live sessions are folded). Those limits are deliberate for a first cut and are named in each package README. In exchange the feature needs no loop, tool, or session-event changes: it is a host Remote plus a client UI plugin, wired through the existing Remote and slot seams.

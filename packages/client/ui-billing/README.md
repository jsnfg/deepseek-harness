# @deepseek-ai/dsh-client-ui-billing

English | [中文](README.zh.md)

Web dashboard for DeepSeek API usage, pricing, cache hit rate, and RMB cost. Two registrations over one shared viewing store: a trigger in the sidebar footer (`sidebar.footer.action`) opens the panel, and an overlay entry (`shell.overlay`) renders the modal and reads the host `usageBilling.snapshot` Remote.

## Composition

- The sidebar trigger shows the data icon in the collapsed rail and an icon-plus-label row when wide; clicking it writes `open: true` to the shared store.
- The overlay panel reads the shared store and renders nothing while closed; opening triggers a snapshot read with loading, retryable error, and ready states.
- Ready state shows process totals (cost, requests, cache hit rate), a per-role token-and-cost table, a per-model table, and pricing provenance (`live`/`fallback` plus `fetchedAt`).

## Services

`inject = ['slots', 'locale', 'remote', 'remote.usageBilling']`. The dashboard reads the `usageBilling/snapshot` Remote through the `api-remotes` client assembly; both target slots are declared by other plugins, so each registration waits on its declaration through `slots.inject()`.

## Model Experience

None, as this is a browser-side UI plugin that renders the host usage-billing Remote and registers nothing model-facing.

#### KV Cache effect

The dashboard only reads the host snapshot; it never alters requests or the model's KV cache reuse.

## Known Limitations and Deferred Work

- The dashboard reads a snapshot on open; it does not stream live usage while the panel stays open. A refresh reopens (or re-triggers) the panel.

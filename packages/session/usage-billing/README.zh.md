# @deepseek-ai/dsh-usage-billing

[English](README.md) | 中文

只读的 DeepSeek API 用量与人民币费用 Remote。它把每个存活会话的 `assistant/message` 用量折叠为按模型统计的 token 总量，按实时或回退的 DeepSeek 价格计费，并返回一个仪表盘快照，包含按模型的费用、缓存命中率与进程总计。

## 配置

```yaml
- id: usage-billing
  name: '@deepseek-ai/dsh-usage-billing'
  config:
    pricingUrl: 'https://api-docs.deepseek.com/zh-cn/quick_start/pricing/'
    refreshIntervalMs: 3600000
```

| 键 | 默认值 | 含义 |
|---|---|---|
| `pricingUrl` | zh-CN DeepSeek 定价页 | 用于抓取实时价格。 |
| `refreshIntervalMs` | `3600000`（一小时） | 两次实时抓取之间的最小毫秒数；范围 `1..604800000`。 |

## 语义

Token 计数遵循 harness 的 `TokenUsage` 约定——互斥的桶：`inputTokens` 是未缓存的输入（prompt 缓存未命中），`cacheReadTokens` 是已缓存的输入（prompt 缓存命中），`outputTokens` 是补全输出。一个模型的费用为

```text
cacheReadTokens × inputCacheHit + inputTokens × inputCacheMiss + outputTokens × output
```

全部除以一百万（价格为 ¥/百万 tokens）。缓存命中率为 `cacheReadTokens / (cacheReadTokens + inputTokens)`。

用量在内存中聚合：首次读取时折叠每个存活 `Session` 的日志；按会话的已消费计数游标保证重复读取不会重复计数，由 replay/fork 种子构造的会话则从整段日志折叠，因此恢复的历史同样会被计入。

快照还携带按角色的 `roles` 分解——`user`、`assistant`、`tool` 与它们的 `total`，每个角色都带有估算的 `tokens` 与归属的 `cost`（人民币）。token 由 `ctx.tokenMeter.estimateMessage` 对每条 surface 消息估算，因此与 token-meter 的固定密度启发式一致；费用归属把一个模型的输出费用分配给 `assistant`，并按其启发式 token 占比在 `user` 与 `tool` 之间分摊输入费用。

## Remote

- `usageBilling/snapshot`——返回 `BillingSnapshot`（价格来源、按模型的 `ModelBilling[]` 与总计）。

价格按需实时抓取并缓存 `refreshIntervalMs`。抓取或解析失败时使用内置的 `DEFAULT_PRICING` 表，且 `pricing.source` 报告 `fallback`。没有价格行的已观察模型仍以 `cost: 0` 报告，因此 token 计数不会消失。

## 模型体验

无，该服务把已记录的会话用量折叠为面向客户端的费用读模型，不注册任何模型可见内容。

#### KV 缓存影响

该服务只读取适配器已记录的 `assistant/message` 用量；它不改变模型的 KV 缓存复用。

## 已知限制与待办工作

- 用量是进程本地的，重启即重置；历史日志只对当前进程中存活的会话折叠。
- 实时定价页解析器针对当前的 markdown 表格形态；页面改版时会无报错地回退到 `DEFAULT_PRICING`。

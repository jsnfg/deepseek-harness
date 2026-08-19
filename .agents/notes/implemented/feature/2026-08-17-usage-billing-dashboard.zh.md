# Agent Note: Usage-billing dashboard — live DeepSeek pricing and per-model RMB cost

Status: implemented

English | [中文](2026-08-17-usage-billing-dashboard.zh.md)

## Problem

Web GUI 只在单个会话维度展示 token 压力（token-meter），却没有任何地方展示会话的实际花费。用户需要一个入口，以人民币回答“我花了多少钱、花在哪个模型、缓存命中率多少”，且价格能跟随 DeepSeek 定价页而非写死的常量。现有服务既没有按模型跨会话聚合 `assistant/message` 用量，也没有客户端界面展示价格来源。

## Decision

同时交付两个包。宿主端 `@deepseek-ai/dsh-usage-billing` 是以 `usageBilling` 为键的 `TypertRemoteService`，提供一个端点 `usageBilling/snapshot`。它按需折叠每个存活 `Session` 的日志（`WeakMap` 的已消费游标保证重复读取不重复计数，replay/fork 种子从整段日志折叠），把 `assistant/message` 的 `usage` 按当前 `request/header` 模型累加进每个模型的桶。桶按 harness 的 `TokenUsage` 约定保持互斥：`inputTokens` 是缓存未命中，`cacheReadTokens` 是缓存命中，`outputTokens` 是输出。费用为 `(cacheReadTokens × inputCacheHit + inputTokens × inputCacheMiss + outputTokens × output) / 1_000_000`；缓存命中率为 `cacheReadTokens / (cacheReadTokens + inputTokens)`。价格按需从 DeepSeek 定价页抓取，按可配置的 `refreshIntervalMs` 缓存，失败时回退到内置 `DEFAULT_PRICING` 表（以 `pricing.source === 'fallback'` 呈现）。没有定价行的模型仍按 `cost: 0` 报告用量。

客户端 `@deepseek-ai/dsh-client-ui-billing` 在一个共享视图 store 上，把触发器注册进 `sidebar.footer.action`、把模态框注册进 `shell.overlay`，并通过 `api-remotes` 客户端装配读取 `usageBilling/snapshot`。两个目标槽都由其他插件声明，因此每次注册都通过 `slots.inject()` 等待其声明。

## Alternatives considered

- **复用 token-meter 做计费。** 它只给单个会话的请求压力定价，不是跨会话总量，也没有价格表或按模型的聚合；扩展它会把压缩侧的估算器耦合到计费界面。
- **完全在浏览器里根据会话事件计算。** 浏览器窗口只持有可见事件窗口而非每个会话的完整日志，且价格抓取应放在宿主端——网络与凭据本就归属那里。
- **用完整视图列代替侧栏触发器加浮层。** 新的中心列需要改动 `ui-layout` 的框架槽和导航状态；浮层加页脚触发器纯粹叠加在现有 `list` 槽上，无需任何 owner 改动。

## Consequences

仪表盘只读，打开时快照一次而非持续流式更新用量，且累加是进程本地的（重启即重置，只折叠存活会话）。这些限制是首版刻意为之，已在两个包的 README 中说明。作为交换，该特性无需改动 loop、工具或会话事件：它就是一个宿主 Remote 加一个客户端 UI 插件，经由现有 Remote 与槽位接缝接入。

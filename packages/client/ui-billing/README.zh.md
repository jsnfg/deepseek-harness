# @deepseek-ai/dsh-client-ui-billing

[English](README.md) | 中文

面向 DeepSeek API 用量、价格、缓存命中率与人民币费用的 Web 仪表盘。两个注册共享一个视图 store：侧栏页脚的触发器（`sidebar.footer.action`）打开面板，浮层条目（`shell.overlay`）渲染模态框并读取宿主 `usageBilling.snapshot` Remote。

## 组成

- 侧栏触发器在折叠 rail 中显示数据图标，在宽栏中显示图标加文字；点击向共享 store 写入 `open: true`。
- 浮层面板读取共享 store，关闭时不渲染任何内容；打开时触发一次快照读取，带加载、可重试错误与就绪三种状态。
- 就绪状态展示进程总计（费用、请求数、缓存命中率）、按角色的 token 与费用表、按模型计费表，以及价格来源（`live`/`fallback` 与 `fetchedAt`）。

## 服务

`inject = ['slots', 'locale', 'remote', 'remote.usageBilling']`。仪表盘通过 `api-remotes` 客户端装配读取 `usageBilling/snapshot` Remote；两个目标槽都由其他插件声明，因此每个注册都通过 `slots.inject()` 等待其声明。

## 模型体验

无，这是一个浏览器端 UI 插件，渲染宿主的 usage-billing Remote，不注册任何模型可见内容。

#### KV 缓存影响

仪表盘只读取宿主快照；它从不改动请求或模型的 KV 缓存复用。

## 已知限制与待办工作

- 仪表盘在打开时读取一次快照；面板保持打开期间不会流式更新用量。刷新需要重新打开（或重新触发）面板。

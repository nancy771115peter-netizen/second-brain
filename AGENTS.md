# Codex 工作对话的技能与插件路由

收到新工作对话的首条任务消息时，在开始实质工作前加载并应用 `session-skill-router`。优先从当前会话的技能列表定位其 `SKILL.md`。如果当前入口没有显示该技能，但本机技能文件可访问且未被禁用，则读取 `C:/Users/LENOVO/.codex/skills/session-skill-router/SKILL.md`。

同一任务的普通跟进沿用已选能力，任务方向或交付物实质变化时重新判断。简单问答可直接处理。

如果当前入口无法读取路由技能，仍按交付物选用当前能访问的技能与插件。缺少必要插件时，主动查找可用方案，继续能做的部分，有合适方案再询问是否安装、启用或连接。

# Second Brain implementation

Read docs/ACCEPTED_PLAN.md and docs/PROGRESS.md before continuing. The accepted plan is authoritative. Reuse mature libraries and existing editor capabilities; keep custom code focused on course knowledge, semantic relations, review rules, and integration. Do not copy whole Nodum or AFFiNE applications.

All authoritative state is stored in the project data directory through the loopback service. Browser storage is only a recoverable cache. A successful save requires a confirmed durable write. Preserve immutable knowledge identities across maps, renames, backup and restore. AI imports are candidates; user review is required before applying them.

Use an isolated data directory for destructive and recovery tests. Never clear the user's browser storage or real knowledge data for verification. Run type checking, meaningful persistence/domain tests, build, and browser verification before claiming completion. Record actual evidence and remaining limitations in docs/PROGRESS.md.

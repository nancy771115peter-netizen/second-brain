# 第二大脑通用版交接

更新时间：2026-12-04 21:15 Asia/Shanghai。工作区 C:\Users\LENOVO\Documents\ChatGPT\第二大脑。

用户已接受完整计划并要求实施，随后设置目标「继续，完成计划」。当前是持续实施验收，不是等待计划审批。无需重复需求访谈或要求再次授权。目标仍 active，Pages 仍 open；不能在未完成门槛时标记完成。

先读 AGENTS.md、session-skill-router、ACCEPTED_PLAN.md、PROGRESS.md 顶部。ACCEPTED_PLAN.md 是权威通用版计划，旧试点方案在 PILOT_ACCEPTED_PLAN.md；GENERAL_VERSION_PLAN_DRAFT.md 仅为原规划快照。Pages 计划为 https://chatgpt.com/space/page_e114e2a184c0819188530072be6fa2d9 ，上次序列13、无评论。

## 当前实现与证据

SQLite 分文档耐久保存、受限原生文档池、多课程/共享正文/独立笔记、流式500MB附件/ZIP64、课程逐项导入、ChatGPT候选、专用无附件Git版本导出已实现。最新51测试、类型检查和生产构建记录见 PROGRESS.md；随后的小修还要最终重跑。不能把原试点证据当作新版验收。

大库为60课程/12000知识/24000成员/12000非空笔记/180地图/24180原生doc/13GB不同难压缩附件。新13.75GB完整包再次恢复、全部文档/附件/历史/审核哈希核对通过，耗时284秒。浏览器热路径30次以上采样均在普通预算内，千卡片压力结果单列。页面内存通过Chromium估计+JS堆+服务RSS采样；不是完整OS/GPU占用。详见 docs/verification/browser-v2.json、final-large-restore.json。

原默认用户 data/ 尚未改动。所有破坏、故障、恢复和测试都在隔离 test-results 或系统临时目录；不得清理用户浏览器或真实知识。

## 继续做什么

1. 完成最新恢复的新来源4324浏览器验证；日常小工作区4321的课程包导入/比较/取消/选择/旧窗口失效、剩余目录/关系回归。AI拒绝/暂缓/采用/去重/错来源/过期及本课笔记独立性已有新UI证据。
2. 最后审查保存、身份、依赖、导入和迁移规则。最新增加普通便签转换（Job快照、3287字符尾部UI已验证）、原生关系删除、混选地图一致性、分支历史和磁盘满恢复回滚。
3. 完成 ACCEPTANCE、资源/依赖/许可说明，最后重跑 check/tests/build/browser，保存源码检查点/发布备份。最后安全升级默认工作区并验证入口；不要现在假报已发布。
4. 只有全部要求完成，才关闭Pages计划与目标。未达到完成条件就保持active并继续，不要求用户重新批准已接受范围。

## 隔离状态和工具

- 4321：test-results/v2-browser，原两课程/共享向量空间/各自笔记/两个500MB文件；本轮又有转换知识563933a7-be5...和审核记录，修订约46。项目db435e62-13b3-48c6-a72d-3c3020798256；原节点e21e4f19-1ea2-49ad-9b26-ed295dd34881；地图243e7fc4-64f7-402f-81c0-619fd4679fbe。
- 4322：test-results/general-scale-1796361311313/recovered，生产验证模式。修订89。导出任务fe00a82e-29ac-40c0-8836-e1ab151cf334完成，archive history/export-XRJR6U/full.zip。原 source 是更早的不可改基准，recovered 已被测试编辑/规范化。
- 4324：test-results/final-large-recovery-1796389589793，新完整恢复。刚启动，尚待浏览器新来源。
- IAB浏览器2：tab1大库归档完成页，tab3日常流程目前高等代数课程笔记。CUA内核可能重置，使用已知tab和browser绑定；本轮最后浏览器活动已关闭。不要改用户另一个Chrome的页面。
- 旧4323是GitHub取回的恢复库，是否运行须核实。实际远程测试版本commit0e0d9b1c4542ba5d64785ca8b52dab0e87392ad5，在私有nancy771115peter-netizen/ai-projects分支codex/second-brain-backup；不是最终源码发布。
- scripts/report-browser-v2.ts 从隔离verification.jsonl整理浏览器证据；scripts/verify-final-large-restore.ts 找最新完整包并再次恢复，已完成，不要无故再复制几十GB。
- 根分支codex/second-brain，基线731afc236a49c4e555b5d7fdd9a30a84ebfb942e。实现大部分未提交，需保存检查点，最终单独记录源码和知识备份。

工具约束：浏览器统一用CUA；活动结束先发browser-complete再调用非CUA工具。每个多调用目标的首个functions.exec同时await update_running_summary。保持简短中文进度，不超过60秒无更新。不要自行派子代理。

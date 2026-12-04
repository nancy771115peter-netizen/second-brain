# 依赖兼容性与剩余告警

核查日期：2026-12-04。以 `package-lock.json`、实际安装元数据和运行结果为准。已完成类型检查、57 项测试与生产构建；这不等于所有上游依赖都没有漏洞。

| 依赖 | 处理 | 实际验证 |
| --- | --- | --- |
| BlockSuite presets / blocks / store 0.19.5 | 同版固定，复用原生编辑器；显式注册 effects，生产构建保留类名 | 原生白板、正文、公式、撤销重做、长便签快照和磁盘恢复 |
| @blocksuite/icons 2.1.75 | 固定兼容导出，避免较新范围版本移除原生编辑器引用的图标 | Node 22.23.2 构建与浏览器操作通过；包声明的 Node <21 范围仍产生 engine 警告 |
| file-type 21.3.2 | 覆盖原依赖，修复已知格式识别资源消耗问题 | 锁文件、构建、原生附件与恢复流程通过；[ZIP 修复公告](https://github.com/advisories/GHSA-j47w-4g3g-c36v) |
| KaTeX 0.18.2 | 覆盖旧依赖 | 原生核定义公式实际渲染；[公告](https://github.com/advisories/GHSA-238p-pmpm-9mq7) |
| minimatch 11.0.8 | 覆盖旧依赖 | 类型检查及编辑器构建通过；[公告](https://github.com/advisories/GHSA-c859-jr93-m5j4) |
| Zod 3.25.76 | 保留编辑器所需的 v3 API，未强制替换为不兼容的 v4 | 剩余 17 个 high 标记来自同一基础告警及上层依赖传播；[公告](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5) |

剩余 Zod 告警涉及超大受约束集合的内存消耗。应用在详细验证前检查单次操作和候选数组数量（各不超过 100），建议界面输入不超过 2 MB；原生文档数、请求、归档展开和条目也有独立边界；本机 JSON 请求、附件和备份也有大小边界。服务只监听 127.0.0.1，校验 Host/Origin。生产页面通过 CSP 禁止外部脚本、连接和框架资源；核心资源均在本机包内。上述措施缩小了入口，未消除上游编辑器所有潜在资源消耗问题。

本版本按个人本机多课程使用，不应把服务改成公网监听，也不应把“测试通过”解释为依赖安全审计已全部清零。后续升级编辑内核时需重新核对 Zod 兼容性、许可、原生快照和上述交互；不要直接执行 `npm audit fix --force` 替换整个内核。

第三方源码未修改，声明及安装包携带的许可文本见 [许可清单](THIRD_PARTY_NOTICES.md) 和 [许可文本](THIRD_PARTY_LICENSES.txt)。

## 多课程新增依赖

- better-sqlite3 13.2.0：本机 Node 22.23.2 预构建加载成功，SQLite 3.54.1；WAL/FULL、事务回滚、备份 API、迁移与恢复实测。MIT，SQLite 公有领域。
- yazl 3.3.1 / yauzl 3.4.0：MIT；实际 13 GB 附件、超过 4 GiB 的 ZIP64 归档、路径/哈希/条目校验、取消及清理。
- @rc-component/virtual-list 1.6.1：MIT；复用原依赖中的成熟虚拟列表并显式锁定。
- 2026-12-04 新运行 npm audit：仍为 17 high、0 critical，基础来源为 Zod 的 GHSA-mrhx-c7xc-m3w5，传播到编辑器依赖。npm 建议升级到不兼容的 Zod 4.6.7；未强制替换 BlockSuite 所需 v3。原始输出保存在隔离 test-results/v2-audit.json。
- 生产构建仍提示主编辑器包较大（约 7.6 MB 未 gzip，约 2.0 MB gzip）；浏览器冷导航和热路径另有实测，不把构建成功当作性能证明。
- 正常启动不开放验证记录入口；仅显式 SECOND_BRAIN_VERIFICATION=1 加 ?verify 时向同一回环服务记录验收数据。COOP/COEP 支持 Chromium 页面内存测量，CSP 仍禁止外部脚本和连接。

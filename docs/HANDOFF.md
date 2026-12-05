# 第二大脑通用版交接

2026-12-05补充：独立源码仓库为 https://github.com/nancy771115peter-netizen/second-brain ，本机origin已连接，用户已将仓库公开，并授权落实MIT开源许可。根LICENSE适用于原创代码与文档，第三方仍遵守原许可；贡献指南见CONTRIBUTING.md。最新使用说明见使用说明.md。旧ai-projects中的私有源码归档和知识版本继续保留；知识数据与附件不随本源码仓库上传。

2026-12-04 23:00 Asia/Shanghai。工作区 C:\Users\LENOVO\Documents\ChatGPT\第二大脑，分支codex/second-brain。用户已接受的通用版计划阶段0—6已完成，不需要重新需求访谈或继续历史已解决待办。

先读ACCEPTED_PLAN.md、PROGRESS.md、ACCEPTANCE.md。PROGRESS_HISTORY.md及PILOT_*是历史记录，里面的旧待办不代表当前状态。Pages计划page_e114e2a184c0819188530072be6fa2d9已标记done，元数据修订3。

## 正式入口和数据

http://127.0.0.1:4317 ，目录data/，已启动。start.ps1/stop.ps1负责启动停止。原有线性代数B1课程、5知识、2地图、7原生文档保留；旧项目/知识/doc/地图身份及原生字节逐项完全一致。浏览器实际公式、关系、地图通过，修订1已保存，无页面错误，未写测试内容。新数据目录仍空白首启。

升级前完整旧目录backups/legacy-before-v2-20261204-224644/data/，迁移前原JSON精确副本也在data/history。勿删除，不用旧程序直接打开新版SQLite目录。回退说明见README。

## 验收与边界

最终类型检查、57测试/12文件、生产构建通过，实际GitHub取回的源码独立目录再次全通过。60课程/12000知识/24000成员/12000非空笔记/180地图/24180文档，13.75GB完整包独立恢复；89历史、151审核事件、13,000,000,070附件字节全部核对。5.5GB课程包含本课独占资源、原生图片/附件/笔迹，603文档哈希全部相符。新来源显示图片像素、公式和独立笔记附件。

浏览器p95：课程69ms、详情127ms、200卡地图236ms、检索561ms、最后30次真实编辑保存144ms。千卡压力首开3.223秒/初次规范化保存5.179秒，单列压力。页面内存估计+服务RSS约1.14GB，归档0.44GB，不是完整OS/GPU占用；冷导航可能使用资源缓存。17 high来自一个Zod基础告警传播，已记录，未不兼容强升。详情见ACCEPTANCE和DEPENDENCIES。

全部故障、破坏与恢复测试均隔离，没有清用户浏览器或真实知识。测试服务4321/4322/4325/4327已核对目录后正常停止；临时页面已关闭，保留正式交付页面。无需删除大型测试目录或重复几十GB验证。

## 源码和知识备份分开

- 正式完整备份backups/release-v0.2.0-1796395648082/full.zip，164428字节，已独立恢复逐项核对。建议用户另复制外置盘，现有副本在同一电脑。default-upgrade.json记录校验与位置。
- 既有私有GitHub nancy771115peter-netizen/ai-projects，分支codex/second-brain-backup。正式知识提交65f244c70b0b9c674e7f911b991d50575e83ad5e，35文件实际取回、比对、重建恢复通过。格式不含附件字节；当前正式库没有附件。含附件缺失和补齐的测试另有证据。release-knowledge-backup.json。
- 源码发布fe41adccc36ad354f50c61c0473585fd846a74a2，远程源码归档提交b339d4dec3e471b16b1fe3203628f82708462cf3，路径second-brain-source/v0.2.0/source-fe41adc.zip，本机在backups/release-v0.2.0-1796395648082/。实际取回384520字节SHA256一致，100文件Windows换行归一后与Git对象相符；独立恢复再次check/57tests/build通过。release-source-backup.json。
- 后续文档提交仅归档发布回执，源码包不包含自身的远程发布回执。源码、知识与含附件完整备份成功分别记录。

本轮无待实现需求。掌握度、复习、题库、OCR、多用户和在线服务是后续范围。未来修改前按AGENTS.md读取当前计划，先判断是否为新范围，不要从历史待办重启已完成项目。

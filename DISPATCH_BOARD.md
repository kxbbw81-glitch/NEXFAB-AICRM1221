# NexFab 外贸 CRM 总调度看板（Control Tower / DISPATCH_BOARD）

> **用途**：本文件是 NexFab 外贸 CRM（`GoodJob`）唯一的总调度台账与多支线协调真相源。  
> **规则**：任何新支线开工、小修复落地、共用表/接口改动或正式发版，**必须先读本文件，完工后回写状态并过 `node scripts/crm-watchdog.mjs` 监督验收**。  
> **当前基准版本**：`v5.3.1-nf.18`（2026-12-30） · **线上入口**：`https://crm.shaoyuai.cn` · **内网入口**：`http://192.168.1.10:4188`

---

## 一、支线总表（Workstreams）

| 编号 | 支线名称 | 当前状态 | 核心改动文件 / 模块 | 依赖共用资产 | 最近提交 / 备注 |
|---|---|---|---|---|---|
| **WS-01** | **邮件协同 & Muse 同步（P0/P1/P2）** | ✅ 已上线 | `backend/src/routes/muse-mail.ts`, `backend/src/muse-mail-ai.ts`, `frontend/src/modules/muse-mail.ts`, `frontend/src/modules/workbench-command.ts` | `muse_mail_threads`, `muse_mail_messages`, `mailbox_sync_status`, `muse_sync_events` | `v5.3.1-nf.14~17`（10箱心跳、单一口径待回复、死信重放、重复合并、筛选/未读/HTML净化） |
| **WS-02** | **服务端 Hostinger REST 直连同步引擎** | 🟡 已合入待收口 | `backend/src/hostinger-mail-engine.ts`, `backend/src/routes/muse-mail.ts`, `frontend/src/modules/email-settings.ts` | `muse_mail_threads`, `muse_mail_messages` | `f2bde76` — ⚠️ **注意与 LM-01 CLI 定时任务及 Webhook 的三路并发边界**（见第二章） |
| **WS-03** | **Hostinger Webhook + Suppression + 9类分类 + 安全加固** | 🟡 已合入待验 | `backend/src/routes/hostinger-webhook.ts`, `backend/src/muse-mail-classifier.ts`, `frontend/src/modules/hostinger-webhook-panel.ts` | `muse-mail-classifier.ts`, `custom_mail_suppression_v1` | `55e696c` — 已扩展 `muse-mail-classifier.ts` 为 9 类分类；需持续核对与 WS-01 待回复口径一致 |
| **WS-04** | **AI 知识库 + 报价参考价 + 3D 耗材话术** | ✅ 已合入 | `backend/src/routes/ai-knowledge-tools.ts`, `frontend/src/modules/ai-knowledge-tools.ts`, `frontend/src/modules/quick-quote.ts`, `frontend/src/modules/tds-qa.ts` | `nexfab-official-data.ts` | `b3c9ddb` — 历史报价参考、AI TDS 提取、多语种话术 |
| **WS-05** | **传统打印耗材产品库（221 款去重导入）** | ✅ 已合入 | `backend/src/print-consumables-catalog-seed.ts`, `backend/src/routes/tools.ts`, `backend/src/server-core/start-server.ts` | `products` 启动幂等同步 | `3f8a1d6` — Starink/ASTA/ORINK 221 款 SKU |
| **WS-06** | **实时 Web Audio 通知音效引擎** | ✅ 已合入 | `frontend/src/modules/sound-notifier.ts`, `frontend/src/shell/25-topbar.html`, `frontend/src/prototype-api.ts` | Topbar UI | `2d43627` — 顶栏音效开关与新消息提醒 |
| **WS-07** | **LM-01 MySQL 每日备份与演练运维** | ✅ 已上线 | `scripts/windows-server-deploy.ps1`, `OPS_HANDOVER.md`, `AGENTS.md` | LM-01 Scheduled Tasks / MySQL 8.0 | `2053393` (`v5.3.1-nf.18`) — 每日自动备份与完整性演练 |

---

## 二、共用基础设施单一权威表（防撞车红线）

> 任何支线不得另起炉灶重复造轮子；如需扩展，必须复用以下唯一权威入口并在本表登记。

| 基础设施域 | 唯一权威入口 | 当前冲突/风险提示 | 调度约束 |
|---|---|---|---|
| **邮件入站同步（三路并存）** | ① `scripts/sync-hostinger-to-crm.mjs`（LM-01 定时任务）<br>② `backend/src/hostinger-mail-engine.ts`（服务端直连）<br>③ `backend/src/routes/hostinger-webhook.ts`（Webhook 推送） | ⚠️ 三路都写入 `ingestSingleMuseEvent`，靠 `externalMessageId` 幂等去重；但若同时开启自动轮询，容易造成重复告警或发信通道混淆 | 后续需在 `email-settings` 明确主通道（Webhook 实时 + 定时对账兜底），禁用重复发信队列 |
| **入站邮件分类器** | `backend/src/muse-mail-classifier.ts`（已统一升级为 9 类） | 严禁在其他路由里再写一套正则/关键词分类 | 所有分类（同步/Webhook/工作台/AI复盘）统一调用 `classifyInboundMail` |
| **待回复数单一口径** | `computePendingReplySummary` + `GET /api/mail/pending-reply/count` | 曾出现 123/117/115 三口径分叉，已统一 | 导航角标、工作台、邮件列表、Watchdog 必须 100% 一致 |
| **退信/退订 Suppression** | `hostinger-webhook.ts`（`custom_mail_suppression_v1`） | 获客开发信与自动回信必须共享此名单 | 任何自动外发前必须查 Suppression + `/api/muse/policy`（Fail-Closed） |
| **产品与官方资料库** | 3D 耗材：`backend/src/nexfab-official-data.ts`<br>传统耗材：`backend/src/print-consumables-catalog-seed.ts` | 两套 SKU 均在启动时幂等写入 | 新增品类沿用幂等 Seed 模式，避免破坏已改单价 |
| **版本号与发版门禁** | `node scripts/bump-version.mjs <ver>` + `node scripts/crm-watchdog.mjs` | 曾出现 5 个提交未升版本号直接合入 | 每次合入 `master` 触发部署前，必须统一升版本、打 annotated tag、跑 Watchdog |

---

## 三、小修复与监督待办池（Hotfix & Watchdog Pool）

> 随手发现的小 Bug、口径偏差、性能/UI 细节统一登记在此，由总调度按优先级批量清理，不再散落各聊天记录。

| ID | 优先级 | 所属模块 | 问题描述 / 验收标准 | 状态 |
|---|---|---|---|---|
| **HF-000** | **P0** | 线上可用性 | **2026-12-30 23:37 首轮 Watchdog 实测**：公网 `https://crm.shaoyuai.cn` 返回 **HTTP 502**，内网 `http://192.168.1.10:4188` 无法连接（疑似 LM-01 休眠/关机或 Node 后端服务退出），需排查 LM-01 服务状态并确认开机自启/永不休眠 | 🔴 进行中告警 |
| **HF-001** | P1 | 邮件同步 | 梳理并明确 LM-01 `GoodJobMailSync`、服务端 `hostinger-mail-engine` 与 `hostinger-webhook` 的主从分工，避免重复轮询或心跳口径漂移 | ⏳ 待确认 |
| **HF-002** | P1 | 邮件分类 | 复核 `55e696c` 升级 9 类分类器后，线上存量会话是否需要再跑一次 `POST /api/muse-mail/reclassify-all` 对齐 | ⏳ 待巡检验证 |
| **HF-003** | P2 | 仓库整洁 | 确认未跟踪的 `SUPPLIER_IMPORT_RECORD.md`、`scripts/prepare-supplier-catalog.cjs` 是否需要入库或归档到 `docs/` | ⏳ 待用户确认 |

---

## 四、监督与发版标准流程（SOP）

1. **开工前（30 秒）**：读 `DISPATCH_BOARD.md`，确认要改的文件是否与「进行中支线」或「共用基础设施」重叠；若是新支线，在表一登记。
2. **开发中**：严守外部化定制原则（`// === CUSTOM ===`），尽量不改底座核心文件，保持向上游 GoodJob 合并的兼容性。
3. **合并/发版前门禁**：
   - 运行 `npm run build --workspace backend && npm run build --workspace frontend` 确认 0 错误；
   - 运行 `node scripts/bump-version.mjs 5.3.1-nf.<N>` 统一版本号，打 annotated tag 并 `git push origin master --tags`。
4. **发版后 6 分钟监督验收**：
   - 运行 `node scripts/crm-watchdog.mjs`（自动校验 `/api/health` 版本、十箱同步心跳与滞后、待回复三端单一口径、死信数、重复会话数、Webhook 状态）；
   - 将异常自动登记到本表「第三章 小修复池」，并更新「第五章 变更台账」。

---

## 五、近期发版与监督台账

| 日期 | 版本 | 关键变更 | Watchdog 验收结论 |
|---|---|---|---|
| 2026-12-23 | `v5.3.1-nf.14` | P0-1/2/3 十箱对账心跳、入站分类器、待回复单一口径 | ✅ 通过（10/10 邮箱上报，待回复 115→82） |
| 2026-12-23 | `v5.3.1-nf.15` | P1-4/5/6 同步事件/死信重放、重复会话合并、自动回信护栏 | ✅ 通过（合并 `redwolf.io`/`papeterieplus.com`，线索 214→44） |
| 2026-12-23 | `v5.3.1-nf.16~17` | P2-7 筛选/未读/HTML净化/发件箱分页/同步观测弹窗 | ✅ 通过（三端待回复 82 一致，历史发件 368/369） |
| 2026-12-29 | `v5.3.1-nf.18` | 服务端 Hostinger 引擎、Webhook+9类分类、AI 知识库、221 耗材、音效、LM-01 每日备份 | ❌ 2026-12-30 23:37 首轮巡检抓到公网 502 / 内网 4188 不可达（已登 `HF-000`） |

# NexFab 外贸 CRM（GoodJob）总调度与运维铁律（AGENTS.md）

你正在参与 **NexFab 外贸 CRM**（`GoodJob` 二次开发，线上 `https://crm.shaoyuai.cn`，内网 `http://192.168.1.10:4188`）的开发、小修复、监督或运维工作。

---

## 一、总调度与多支线防撞车规则（必须严格执行）

1. **单一真相源（开工必读、完工必写）**
   - 任何新需求、支线开发、小修复或运维变更前，**必须先读取根目录的 `DISPATCH_BOARD.md`**。
   - 严禁在未查看 `DISPATCH_BOARD.md` 的情况下私自新增第二套邮件同步脚本、第二套邮件分类器、第二套待回复计数或重复的数据库表。
   - 完工后必须更新 `DISPATCH_BOARD.md`（支线状态、小修复池、发版台账）。

2. **共用资产唯一权威原则**
   - **邮件分类**：唯一入口 `backend/src/muse-mail-classifier.ts`（`classifyInboundMail`）。
   - **待回复口径**：唯一入口 `computePendingReplySummary` 与 `GET /api/mail/pending-reply/count`。
   - **外部化定制**：新增业务模块优先使用独立文件 + `// === CUSTOM ===` 标记，减少对上游底座核心文件的侵入，便于同步上游更新。

3. **统一发版与监督验收门禁**
   - 每次提交上线必须先执行 `npm run build --workspace backend && npm run build --workspace frontend` 确认 0 错误。
   - 必须通过 `node scripts/bump-version.mjs 5.3.1-nf.<N>` 统一版本号、创建 annotated tag（`git tag -a v5.3.1-nf.<N> -m "..."`）并 `git push origin master --tags`。
   - 线上部署完成（约 5–6 分钟）或日常巡检时，**必须执行 `node scripts/crm-watchdog.mjs`** 验证健康度、版本一致性、十箱同步滞后、待回复单一口径与死信队列。

---

## 二、LM-01 服务器运维与安全红线（零预算生产环境）

完整运维交接背景见同目录 `OPS_HANDOVER.md`。

1. **架构与灾备**：Node.js (Express) 后端（端口 `4188`，托管 `frontend/dist`）+ MySQL 8.0，运行在公司 LM-01 Win10 主机；数据与每日备份存放在非系统盘（D/E 盘）并同步至公司 NAS（保留 30 天）。
2. **先备份、再确认、后执行**：任何修改数据库结构、清理/删除数据、重启生产服务、变更防火墙规则或修改人员权限的操作，**执行前必须先完成备份并获得用户明确确认**。
3. **密钥与密码零泄露**：严禁在对话回复、日志、脚本、Git 提交或外部请求中明文打印 `.env` 中的数据库密码、`JWT_SECRET`、`PROVIDER_CREDENTIAL_KEY`、API Token 或员工密码。
4. **数据不出内网**：严禁将客户名单、订单、报价单等业务数据发送至未经授权的外部接口。
5. **可回滚与只读优先**：修改 `.env`、计划任务或部署脚本前保留时间戳备份；体检与监督巡检默认只读，不主动重启或修改线上配置。

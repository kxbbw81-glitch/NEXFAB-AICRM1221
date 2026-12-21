# GoodJob CRM / NexFab CRM 修改历史总计

> 更新时间：2026-12-21  
> 关联仓库：`kxbbw81-glitch/GoodJobCRM`（底层 `huangguojia/GoodJob` v5.3.1）与 `kxbbw81-glitch/NEXFAB-AICRM1221`（Next.js + Prisma 自研版 V7.29）

---

## 一、底层版本升级与抗冲突外挂重构（GoodJob）

- **`59d960a`**：合并上游 `huangguojia/GoodJob` `3.6.1 → 5.3.1`（`98fab8c`），保留全部快速报价台、91-SKU 耗材库与 LM-01 自动部署脚本；将自有定制抽离为独立外挂文件并加注 `CUSTOM START/END`：
  - 后端：`backend/src/types/quick-quote.ts`、`backend/src/mysql-store/quick-quote.ts`
  - 前端：`frontend/src/modules/models/quick-quote.ts`、`frontend/src/views/33-quick-quote.html`、`frontend/src/styles/99-quick-quote.css`

## 二、全邮箱白盒协同、多封往来 AI 客户分析与直接回复

- **`7a944da`**：新增独立外挂模块「邮件协同与客户分析」，MySQL 独立建表 `muse_mail_threads` / `muse_mail_messages`；支持外部 HTTP Webhook 入库去重、同一客户 1~N 封往来串联、多封邮件 AI 客户分析（意向 A/B/C、需求、已承诺事项、风险卡点、建议接管），主管与管理员公开全团队邮箱。
- **`50b215a`**：新增 Hostinger Agentic Mail（15 邮箱：`@nexfab3d.com` + `@shop.nexfab3d.com`）同步桥接脚本 `scripts/sync-hostinger-to-crm.mjs`，自动过滤退信与冷开发信。
- **`140bbdd`**：更名为「邮件协同 · 分析」；后端加入 2 并发 AI 复盘防抖队列与批量复盘接口；前端新增「一键导出客户分析总表 (CSV/Excel)」与「批量 AI 复盘」；新增本机定时任务安装脚本 `scripts/install-hostinger-sync-task.ps1`。
- **`9d733e5`**：后端自动识别 `@nexfab3d.com` / `@shop.nexfab3d.com` → `imap.hostinger.com:993`，线上 10 个发件箱已全部自动填入 Hostinger 主机并停用无密码无效 IMAP 轮询。
- **`9d2dd7c`**：同步脚本升级为 `Sent` 文件夹至少回溯 90 天、匹配全部 `To/CC` 与同公司企业域名、增加本地 `synced-ids.json` 去重缓存；完成 365 天全量 **509/509 封**双向邮件补齐。
- **`d6a7545`**：收口侧边栏邮件入口（隐藏旧报错「邮件中心」）；新增 `muse_mail_outbox` 出箱表与「立即发送邮件给客户」直接回复能力；本机守护进程（`NexFab-CRM-Mail-Sync.vbs`）升级为 **20 秒极速发信 + 5 分钟增量同步**。

## 三、nexfab 官方 VI 换肤与局域网兼容修复

- **`7cea45a` & `2ae41cd`**：移除原版交流群、VIP 社群、打赏二维码与 GitHub 导流；按 `nexfab-site` 官方 VI（`#0b0f1a` 深空底、`#2f6bff` 科技蓝、`#ffb81c` 琥珀金、官方三色立方体 SVG Logo、`.spec-card` 参数卡与 10 色耗材色板条）重构登录页与侧边栏品牌。
- **`3045073`**：在首屏脚本 `frontend/src/bootstrap/bootstrap-script.html` 注入 `crypto.randomUUID` polyfill，彻底修复局域网 `http://192.168.1.10:4188` 登录后 `crypto.randomUUID is not a function` 报错。

## 四、供应商管理 & 客户管理全量导入与线上补齐

- **`d351d19`**：
  - 导入 7 家核心供应商（科雷迪、彩多屋、启富塑胶、德洁集团、艾派克 APEXMIC、珠海美图科技 Mature Tech、Starink）；
  - 生成标准双 Sheet 模板 `templates/nexfab_供应商批量导入标准模板.xlsx`（含 17 个导入字段 + 6 大类新供应商准入资料清单）与批量导入脚本 `scripts/import-suppliers-excel.mjs`；
  - 新增分级客户导入脚本 `scripts/import-mail-customers-to-crm.mjs`，将全部真实互动客户按 A/B/C 分级导入客户管理。
- **线上历史记录核查与补齐（`https://crm.shaoyuai.cn`）**：完成 18 位新增未评级邮件会话的 AI 复盘，补齐 17 位新互动客户（新增 15、更新 2），最终留存 **181 位分级客户 / 186 条邮件会话 / 7 家供应商 / 91 SKU 产品库**。

## 五、后续融合与运维提交记录

- **`GoodJob`（`e3cb20c` ~ `e879fca`）**：融合移植 P0/P1 模块（晨会简报、样品、复购、报价治理与 TDS 问答），修复 LM-01 服务启用、`frpc.toml` UTF-8 无 BOM 写入，并将公网域名重新路由回 `GoodJobCRM`（端口 `4188`）。
- **`NEXFAB-AICRM1221`（`f2609f7` ~ `15e0d09`）**：默认角色密码哈希、样品/订单/91-SKU RAG/排产视图、MySQL 8.4 默认值兼容、CI 保持 frpc 在线、还原 nexfab 官方 VI。

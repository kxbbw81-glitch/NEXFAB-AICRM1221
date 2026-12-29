// === CUSTOM: System Settings -> Email Settings (10 Company Mailboxes + Provider Presets + Muse Multi-Account & Reply Rules) ===
import { escapeHtml, qs } from "./shared";
import { api, toast } from "./ui";
import { mountHostingerWebhookPanel } from "./hostinger-webhook-panel";

interface EmailProviderPreset {
  id: string;
  name: string;
  smtpHost: string;
  smtpPort: number;
  smtpSecure: boolean;
  imapHost: string;
  imapPort: number;
  imapSecure: boolean;
  tip: string;
}

interface CompanyMailbox {
  id: string;
  email: string;
  displayName: string;
  provider: string;
  purpose: "customer_reply" | "prospecting" | "official" | "fulfillment";
  smtpHost: string;
  smtpPort: number;
  smtpSecure: boolean;
  imapHost: string;
  imapPort: number;
  imapSecure: boolean;
  hasPassword: boolean;
  enabled: boolean;
  notes: string;
  updatedAt: string;
}

interface MuseExternalAccount {
  id: string;
  name: string;
  purpose: "prospecting" | "customer_reply" | "fulfillment" | "monitor_only";
  enabled: boolean;
  webhookSecret: string;
  mailboxes: string[];
  autoCreateLead: boolean;
  onlyLeadOnInbound: boolean;
  autoAnalyzeOnNewMessage: boolean;
  allowAutoReply: boolean;
  notes: string;
  lastActiveAt: string;
  totalEvents: number;
}

interface MuseReplyRule {
  id: string;
  name: string;
  enabled: boolean;
  triggerKeywords: string[];
  requiredPoints: string;
  forbiddenPoints: string;
  tone: string;
  templateEn: string;
  isBuiltin?: boolean;
}

interface MuseConfig {
  webhookSecret: string;
  autoCreateLead: boolean;
  autoAnalyzeOnNewMessage: boolean;
  autoDraftOnTakeover?: boolean;
  accounts?: MuseExternalAccount[];
  replyRules?: MuseReplyRule[];
}

const MBX_PURPOSE_LABELS: Record<CompanyMailbox["purpose"], { label: string; cls: string }> = {
  customer_reply: { label: "客户回复主号", cls: "grade-A" },
  prospecting: { label: "获客开发信", cls: "ai" },
  official: { label: "官方总邮箱", cls: "grade-B" },
  fulfillment: { label: "样品/售后", cls: "human" }
};

const MUSE_PURPOSE_LABELS: Record<MuseExternalAccount["purpose"], string> = {
  prospecting: "获客开发型",
  customer_reply: "客户回复型",
  fulfillment: "样品/售后型",
  monitor_only: "纯监听归档"
};

interface HostingerEnginePublic {
  enabled: boolean;
  intervalMinutes: number;
  syncDays: number;
  lastRunAt: string;
  lastRunSummary: string;
  activeTokenCount: number;
  discoveredMailboxCount: number;
  tokens: Array<{
    id: string;
    label: string;
    tokenMasked: string;
    hasToken: boolean;
    enabled: boolean;
    mailboxes: Array<{ resourceId: string; address: string }>;
    lastSyncAt: string;
    lastError: string;
    totalSynced: number;
  }>;
}

const esState = {
  tab: "mailboxes" as "mailboxes" | "muse" | "rules" | "webhook",
  presets: [] as EmailProviderPreset[],
  mailboxes: [] as CompanyMailbox[],
  museConfig: null as MuseConfig | null,
  hostingerEngine: null as HostingerEnginePublic | null,
  selectedMuseAccId: "default",
  showAddMailbox: false,
  editingMailboxId: "",
  showAddHostingerToken: false,
  syncingHostinger: false,
  showAddMuseAcc: false,
  showAddRule: false
};

export async function renderEmailSettingsSection(): Promise<void> {
  const host = qs<HTMLElement>("#emailSettingsMount");
  if (!host) return;

  try {
    const [mbRes, museRes, hRes] = await Promise.all([
      api<{ ok: boolean; presets: EmailProviderPreset[]; mailboxes: CompanyMailbox[] }>("/api/settings/mailboxes"),
      api<{ config: MuseConfig }>("/api/muse-mail/config").catch(() => null),
      api<{ ok: boolean; engine: HostingerEnginePublic }>("/api/settings/hostinger-engine").catch(() => null)
    ]);
    esState.presets = mbRes?.presets || [];
    esState.mailboxes = mbRes?.mailboxes || [];
    esState.museConfig = museRes?.config || null;
    esState.hostingerEngine = hRes?.engine || null;
    draw(host);
  } catch (err) {
    host.innerHTML = `
      <div class="section-head"><div class="section-title"><div><h2>📧 邮箱设置 & Muse 接入配置</h2><p class="section-subtitle">${escapeHtml(err instanceof Error ? err.message : "仅主管和管理员可管理邮箱设置")}</p></div></div></div>
    `;
  }
}

function draw(host: HTMLElement) {
  const cfg = esState.museConfig;
  const museAccounts = cfg?.accounts || [];
  const rules = cfg?.replyRules || [];
  const selectedAcc = museAccounts.find((a) => a.id === esState.selectedMuseAccId) || null;
  const activeSecret = selectedAcc ? selectedAcc.webhookSecret : (cfg?.webhookSecret || "");
  const sampleMailbox = selectedAcc?.mailboxes?.[0] || esState.mailboxes[0]?.email || "xuwei@nexfab3d.com";
  const baseUrl = window.location.origin;

  const editingMbx = esState.editingMailboxId
    ? esState.mailboxes.find((m) => m.id === esState.editingMailboxId) || null
    : null;
  const formMbxPreset = editingMbx
    ? (esState.presets.find((p) => p.id === editingMbx.provider) || esState.presets[0])
    : esState.presets[0];

  const he = esState.hostingerEngine;
  const hostingerEngineCard = `
    <div style="border:1px solid #bfdbfe;border-radius:11px;padding:12px 14px;background:linear-gradient(180deg,#eff6ff 0%,#ffffff 100%);display:grid;gap:10px;">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">
        <div>
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            <b style="font-size:13.5px;color:#0f172a;">⚡ 服务器端 Hostinger 官方 Mail API 24小时自动收发引擎</b>
            <span class="mm-badge ${he && he.activeTokenCount > 0 ? "grade-A" : "human"}">${he && he.activeTokenCount > 0 ? `云端在线 · 已接入 ${he.activeTokenCount} 个 Token / ${he.discoveredMailboxCount} 邮箱` : "未绑定 API Token"}</span>
          </div>
          <div class="mm-cfg-hint" style="margin-top:3px;">
            直接在 CRM 后端调用 Hostinger Mail REST API（无需 Python SDK 或本机电脑常开）：每 3 分钟自动增量拉信 + 邮件协同点发送秒级直发。
            ${he?.lastRunSummary ? `<br/>最近同步：<b>${escapeHtml(he.lastRunSummary)}</b>` : ""}
          </div>
        </div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;">
          <button type="button" class="btn" id="esHostingerSyncNow" ${esState.syncingHostinger || !he?.activeTokenCount ? "disabled" : ""}>${esState.syncingHostinger ? "同步中..." : "立即云端同步"}</button>
          <button type="button" class="btn primary" id="esToggleAddHToken">${esState.showAddHostingerToken ? "收起" : "+ 绑定 Hostinger API Token"}</button>
        </div>
      </div>

      ${esState.showAddHostingerToken ? `
        <div class="mm-cfg-form">
          <div class="mm-cfg-form-grid">
            <label><span>通道备注名称</span><input type="text" id="esHTokLabel" placeholder="如：nexfab3d.com 主域 / shop.nexfab3d.com 获客域" /></label>
            <label><span>Hostinger Mail API Token *</span><input type="password" id="esHTokSecret" autocomplete="new-password" placeholder="粘贴 Hostinger 后台生成的 Mail API Token" /></label>
          </div>
          <div style="display:flex;justify-content:flex-end;gap:8px;">
            <button type="button" class="btn" id="esCancelAddHToken">取消</button>
            <button type="button" class="btn primary" id="esSubmitAddHToken">验证并绑定 Token</button>
          </div>
        </div>
      ` : ""}

      ${he && he.tokens.length ? `
        <div style="display:grid;gap:6px;">
          ${he.tokens.map((t) => `
            <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;padding:8px 10px;border-radius:8px;background:#fff;border:1px solid #dbeafe;font-size:12px;">
              <div>
                <b>${escapeHtml(t.label)}</b>
                <code style="margin-left:6px;font-size:11px;color:#475569;">${escapeHtml(t.tokenMasked)}</code>
                <span class="mm-badge grade-B" style="margin-left:6px;">${t.mailboxes.length} 邮箱</span>
                <span style="margin-left:6px;color:#64748b;">累计同步 ${t.totalSynced} 封</span>
                ${t.lastError ? `<span class="mm-badge alert" style="margin-left:6px;">${escapeHtml(t.lastError)}</span>` : ""}
                <div style="font-size:11px;color:#64748b;margin-top:2px;">${escapeHtml(t.mailboxes.map((m) => m.address).join(" · ") || "等待首次同步发现邮箱")}</div>
              </div>
              ${!t.id.startsWith("htok_env_") ? `<button type="button" class="btn btn-ghost danger nf-xs-btn" data-es-del-htok="${escapeHtml(t.id)}">移除</button>` : `<span class="mm-badge grade-C">环境变量</span>`}
            </div>
          `).join("")}
        </div>
      ` : ""}
    </div>
  `;

  const mailboxesTabHtml = `
    <div style="display:grid;gap:12px;">
      ${hostingerEngineCard}
      <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">
        <div style="font-size:12px;color:var(--muted,#64748b);">
          已配置 <b>${esState.mailboxes.length}</b> 个企业邮箱（含默认内置的 10 个 NexFab Hostinger 账号）；支持随时新增、点击「编辑」修改 SMTP/IMAP 与密码，并一键套用 10 大常用邮箱服务商参数。
        </div>
        <button type="button" class="btn primary" id="esToggleAddMbx">${esState.showAddMailbox ? "收起表单" : "+ 添加邮箱账号"}</button>
      </div>

      ${(esState.showAddMailbox || editingMbx) ? `
        <div class="mm-cfg-form" id="esAddMbxForm">
          <div style="font-weight:700;font-size:13px;color:#0f172a;">
            ${editingMbx ? `✏️ 编辑邮箱账号：${escapeHtml(editingMbx.email)}` : "➕ 添加新邮箱账号"}
          </div>
          <div class="mm-cfg-form-grid">
            <label>
              <span>选择邮箱服务商（自动填入 SMTP / IMAP）</span>
              <select id="esMbxProvider">
                ${esState.presets.map((p) => `<option value="${escapeHtml(p.id)}" ${(editingMbx ? editingMbx.provider : esState.presets[0]?.id) === p.id ? "selected" : ""}>${escapeHtml(p.name)}</option>`).join("")}
              </select>
            </label>
            <label>
              <span>邮箱用途</span>
              <select id="esMbxPurpose">
                <option value="customer_reply" ${(editingMbx?.purpose || "customer_reply") === "customer_reply" ? "selected" : ""}>客户回复主号</option>
                <option value="prospecting" ${editingMbx?.purpose === "prospecting" ? "selected" : ""}>获客开发信</option>
                <option value="official" ${editingMbx?.purpose === "official" ? "selected" : ""}>官方总邮箱</option>
                <option value="fulfillment" ${editingMbx?.purpose === "fulfillment" ? "selected" : ""}>样品 / 售后跟进</option>
              </select>
            </label>
            <label>
              <span>邮箱地址 *</span>
              <input type="text" id="esMbxEmail" value="${escapeHtml(editingMbx?.email || "")}" ${editingMbx ? "readonly style=\"background:#f1f5f9;\"" : ""} placeholder="例如：sales@nexfab3d.com" />
            </label>
            <label>
              <span>发件人显示名</span>
              <input type="text" id="esMbxName" value="${escapeHtml(editingMbx?.displayName || "")}" placeholder="例如：Alex | NexFab" />
            </label>
            <label>
              <span>SMTP 服务器</span>
              <input type="text" id="esMbxSmtpHost" value="${escapeHtml(editingMbx?.smtpHost || formMbxPreset?.smtpHost || "smtp.hostinger.com")}" />
            </label>
            <label>
              <span>SMTP 端口（SSL）</span>
              <input type="text" id="esMbxSmtpPort" value="${editingMbx?.smtpPort || formMbxPreset?.smtpPort || 465}" />
            </label>
            <label>
              <span>IMAP 服务器</span>
              <input type="text" id="esMbxImapHost" value="${escapeHtml(editingMbx?.imapHost || formMbxPreset?.imapHost || "imap.hostinger.com")}" />
            </label>
            <label>
              <span>IMAP 端口（SSL）</span>
              <input type="text" id="esMbxImapPort" value="${editingMbx?.imapPort || formMbxPreset?.imapPort || 993}" />
            </label>
            <label>
              <span>邮箱密码 / 客户端授权码（${editingMbx?.hasPassword ? "已配置，留空保持不变" : "选填，服务端保存"}）</span>
              <input type="password" id="esMbxPass" autocomplete="new-password" placeholder="${editingMbx?.hasPassword ? "留空保持原密码，输入新值则覆盖" : "留空表示通过 HostingerCLI / Muse 授权"}" />
            </label>
            <label>
              <span>备注说明</span>
              <input type="text" id="esMbxNotes" value="${escapeHtml(editingMbx?.notes || "")}" placeholder="如：欧洲区开发信专用" />
            </label>
          </div>
          <div id="esPresetTip" class="mm-cfg-hint">提示：${escapeHtml(formMbxPreset?.tip || "")}</div>
          <div style="display:flex;justify-content:flex-end;gap:8px;">
            <button type="button" class="btn" id="esCancelAddMbx">取消</button>
            <button type="button" class="btn primary" id="esSubmitAddMbx">${editingMbx ? "保存修改" : "确认添加邮箱"}</button>
          </div>
        </div>
      ` : ""}

      <div style="overflow-x:auto;border:1px solid var(--line,#e2e8f0);border-radius:10px;">
        <table class="p0-table">
          <thead>
            <tr>
              <th>邮箱地址</th>
              <th>发件显示名</th>
              <th>服务商</th>
              <th>用途定位</th>
              <th>SMTP / IMAP 配置</th>
              <th>状态</th>
              <th style="text-align:right;">操作</th>
            </tr>
          </thead>
          <tbody>
            ${esState.mailboxes.map((m) => {
              const pInfo = MBX_PURPOSE_LABELS[m.purpose] || MBX_PURPOSE_LABELS.customer_reply;
              const provName = esState.presets.find((p) => p.id === m.provider)?.name || m.provider;
              return `
                <tr>
                  <td>
                    <b>${escapeHtml(m.email)}</b>
                    ${m.notes ? `<div style="font-size:11px;color:#64748b;">${escapeHtml(m.notes)}</div>` : ""}
                  </td>
                  <td>${escapeHtml(m.displayName || "—")}</td>
                  <td>${escapeHtml(provName)}</td>
                  <td><span class="mm-badge ${pInfo.cls}">${pInfo.label}</span></td>
                  <td style="font-size:11.5px;color:#475569;font-family:ui-monospace,monospace;">
                    ${escapeHtml(m.smtpHost)}:${m.smtpPort} / ${escapeHtml(m.imapHost)}:${m.imapPort}
                    ${m.hasPassword ? `<span class="mm-badge grade-A" style="margin-left:4px;">已填密码</span>` : ""}
                  </td>
                  <td><span class="mm-badge ${m.enabled ? "grade-A" : "paused"}">${m.enabled ? "启用中" : "已停用"}</span></td>
                  <td style="text-align:right;white-space:nowrap;">
                    <button type="button" class="btn nf-xs-btn" data-es-edit-mbx="${escapeHtml(m.id)}">编辑</button>
                    <button type="button" class="btn nf-xs-btn" data-es-toggle-mbx="${escapeHtml(m.id)}" data-next="${m.enabled ? "0" : "1"}">${m.enabled ? "停用" : "启用"}</button>
                    <button type="button" class="btn btn-ghost danger nf-xs-btn" data-es-del-mbx="${escapeHtml(m.id)}">删除</button>
                  </td>
                </tr>
              `;
            }).join("")}
          </tbody>
        </table>
      </div>
    </div>
  `;

  const museTabHtml = cfg ? `
    <div style="display:grid;gap:12px;">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">
        <div style="font-size:12px;color:var(--muted,#64748b);">
          与「邮件协同 → ⚙ 管理员接入」实时共享同一套配置：支持添加多个 Muse 账号（获客/回复/售后/监听），各享独立密钥与邮箱白名单。
        </div>
        <button type="button" class="btn primary" id="esToggleAddMuse">${esState.showAddMuseAcc ? "收起表单" : "+ 添加 Muse 账号"}</button>
      </div>

      ${esState.showAddMuseAcc ? `
        <div class="mm-cfg-form">
          <div class="mm-cfg-form-grid">
            <label><span>Muse 账号名称 *</span><input type="text" id="esMuseName" placeholder="如：Muse-欧美获客组" /></label>
            <label><span>功能定位</span>
              <select id="esMusePurpose">
                <option value="prospecting">获客开发型（仅客户回信建线索）</option>
                <option value="customer_reply" selected>客户回复型（全量同步 + 防乱回）</option>
                <option value="fulfillment">样品/售后型（不重复建陌生线索）</option>
                <option value="monitor_only">纯监听归档（禁止自动回复）</option>
              </select>
            </label>
          </div>
          <label style="display:grid;gap:4px;"><span>绑定邮箱白名单（选填，多个用逗号分隔；留空不限）</span>
            <input type="text" id="esMuseBoxes" placeholder="如：lina@shop.nexfab3d.com, alex.miller@shop.nexfab3d.com" />
          </label>
          <div style="display:flex;justify-content:flex-end;gap:8px;">
            <button type="button" class="btn primary" id="esSubmitAddMuse">确认添加并生成 X-Muse-Token</button>
          </div>
        </div>
      ` : ""}

      <div class="mm-acc-list">
        <div class="mm-acc-card ${esState.selectedMuseAccId === "default" ? "is-selected" : ""}" data-es-sel-muse="default">
          <div class="mm-acc-top">
            <div><b>默认主通道（全局兼容）</b> <span class="mm-badge grade-A">系统默认</span></div>
            <small style="color:#64748b;">兼容 10 邮箱同步脚本</small>
          </div>
        </div>
        ${museAccounts.map((a) => `
          <div class="mm-acc-card ${esState.selectedMuseAccId === a.id ? "is-selected" : ""}" data-es-sel-muse="${escapeHtml(a.id)}">
            <div class="mm-acc-top">
              <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                <b>${escapeHtml(a.name)}</b>
                <span class="mm-badge ai">${MUSE_PURPOSE_LABELS[a.purpose] || a.purpose}</span>
                <span class="mm-badge ${a.enabled ? "grade-A" : "paused"}">${a.enabled ? "启用中" : "已停用"}</span>
              </div>
              <div style="display:flex;gap:6px;">
                <button type="button" class="btn nf-xs-btn" data-es-toggle-muse="${escapeHtml(a.id)}" data-next="${a.enabled ? "0" : "1"}">${a.enabled ? "停用" : "启用"}</button>
                <button type="button" class="btn btn-ghost danger nf-xs-btn" data-es-del-muse="${escapeHtml(a.id)}">删除</button>
              </div>
            </div>
            <div class="mm-acc-meta">
              <span>邮箱白名单：${a.mailboxes.length ? escapeHtml(a.mailboxes.join(", ")) : "全部邮箱"}</span>
              <span>累计推送：${a.totalEvents || 0} 条</span>
            </div>
          </div>
        `).join("")}
      </div>

      <div class="mm-config-row">
        <input type="text" id="esSecretInput" readonly value="${escapeHtml(activeSecret)}" />
        <button type="button" class="btn" id="esCopySecret">复制 X-Muse-Token</button>
        <button type="button" class="btn btn-ghost danger" id="esRotateSecret">重置当前密钥</button>
      </div>
      <pre style="margin:0;padding:10px 12px;border-radius:8px;background:#0f172a;color:#f8fafc;font-size:11.5px;overflow-x:auto;">POST ${escapeHtml(baseUrl)}/api/muse/events
Header: X-Muse-Token: ${escapeHtml(activeSecret)}
GET  ${escapeHtml(baseUrl)}/api/muse/policy?customerEmail=buyer@example.com&mailbox=${escapeHtml(sampleMailbox)}</pre>
    </div>
  ` : `<div style="color:#64748b;font-size:12px;">暂无 Muse 接入配置权限。</div>`;

  const rulesTabHtml = cfg ? `
    <div style="display:grid;gap:12px;">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">
        <label class="mm-chk" style="font-weight:600;">
          <input type="checkbox" id="esAutoDraftToggle" ${cfg.autoDraftOnTakeover !== false ? "checked" : ""} />
          <span>人工接管客户邮件时，自动按规则生成英文回复草稿（与邮件协同实时同步）</span>
        </label>
        <button type="button" class="btn primary" id="esToggleAddRule">${esState.showAddRule ? "收起表单" : "+ 添加回复规则"}</button>
      </div>

      ${esState.showAddRule ? `
        <div class="mm-cfg-form">
          <div class="mm-cfg-form-grid">
            <label><span>规则名称 *</span><input type="text" id="esRuleName" placeholder="如：欧洲经销商大货阶梯报价" /></label>
            <label><span>触发关键词（逗号分隔）</span><input type="text" id="esRuleKw" placeholder="distributor, wholesale, container" /></label>
          </div>
          <label style="display:grid;gap:4px;"><span>必含要点</span><textarea id="esRuleReq" rows="2" placeholder="如：7天有效期、T/T付款、提供TDS/RoHS..."></textarea></label>
          <label style="display:grid;gap:4px;"><span>禁区红线</span><input type="text" id="esRuleForb" value="严禁主动提 PayPal；严禁与 Muse 历史承诺矛盾" /></label>
          <div style="display:flex;justify-content:flex-end;"><button type="button" class="btn primary" id="esSubmitAddRule">确认新增规则</button></div>
        </div>
      ` : ""}

      <div class="mm-acc-list">
        ${rules.map((r) => `
          <div class="mm-acc-card">
            <div class="mm-acc-top">
              <div><b>${escapeHtml(r.name)}</b> <span class="mm-badge ${r.enabled ? "grade-A" : "paused"}">${r.enabled ? "启用" : "停用"}</span></div>
              <div style="display:flex;gap:6px;">
                <button type="button" class="btn nf-xs-btn" data-es-toggle-rule="${escapeHtml(r.id)}" data-next="${r.enabled ? "0" : "1"}">${r.enabled ? "停用" : "启用"}</button>
                ${!r.isBuiltin ? `<button type="button" class="btn btn-ghost danger nf-xs-btn" data-es-del-rule="${escapeHtml(r.id)}">删除</button>` : ""}
              </div>
            </div>
            <div class="mm-cfg-hint" style="margin-top:4px;"><b>必含要点：</b>${escapeHtml(r.requiredPoints || "—")}</div>
          </div>
        `).join("")}
      </div>
    </div>
  ` : "";

  host.innerHTML = `
    <div class="section-head">
      <div class="section-title">
        <span class="icon"><svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/></svg></span>
        <div>
          <h2>邮箱设置（企业邮箱池 & Muse 管理员接入）</h2>
          <p class="section-subtitle">统一管理公司 10 个发件/收件邮箱（支持一键套用常用邮箱服务商），并与「邮件协同 → 管理员接入」的 Muse 多账号及回复规则实时同步。</p>
        </div>
      </div>
    </div>

    <div class="mm-cfg-tabs" style="margin:12px 0;">
      <button type="button" class="mm-cfg-tab ${esState.tab === "mailboxes" ? "is-active" : ""}" data-es-tab="mailboxes">1. 企业邮箱账号 (${esState.mailboxes.length})</button>
      <button type="button" class="mm-cfg-tab ${esState.tab === "muse" ? "is-active" : ""}" data-es-tab="muse">2. Muse 多账号接入 (${museAccounts.length + 1})</button>
      <button type="button" class="mm-cfg-tab ${esState.tab === "rules" ? "is-active" : ""}" data-es-tab="rules">3. 人工接管回复规则 (${rules.length})</button>
      <button type="button" class="mm-cfg-tab ${esState.tab === "webhook" ? "is-active" : ""}" data-es-tab="webhook">4. Hostinger Webhook & 抑制表</button>
    </div>

    ${esState.tab === "mailboxes" ? mailboxesTabHtml : esState.tab === "muse" ? museTabHtml : esState.tab === "rules" ? rulesTabHtml : `<div id="esHostingerWebhookMount"></div>`}
  `;

  bindEvents(host);
  if (esState.tab === "webhook") {
    const mount = qs<HTMLElement>("#esHostingerWebhookMount", host);
    if (mount) void mountHostingerWebhookPanel(mount);
  }
}

function bindEvents(host: HTMLElement) {
  host.querySelectorAll<HTMLButtonElement>("[data-es-tab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      esState.tab = (btn.dataset.esTab || "mailboxes") as typeof esState.tab;
      draw(host);
    });
  });

  // Hostinger Native Cloud Sync Engine
  qs<HTMLButtonElement>("#esToggleAddHToken", host)?.addEventListener("click", () => {
    esState.showAddHostingerToken = !esState.showAddHostingerToken;
    draw(host);
  });
  qs<HTMLButtonElement>("#esCancelAddHToken", host)?.addEventListener("click", () => {
    esState.showAddHostingerToken = false;
    draw(host);
  });
  qs<HTMLButtonElement>("#esSubmitAddHToken", host)?.addEventListener("click", async () => {
    const apiToken = qs<HTMLInputElement>("#esHTokSecret", host)?.value.trim() || "";
    const label = qs<HTMLInputElement>("#esHTokLabel", host)?.value.trim() || "";
    if (!apiToken) { toast("请粘贴 Hostinger Mail API Token"); return; }
    try {
      const res = await api<{ ok: boolean; entry: { label: string; mailboxCount: number }; engine: HostingerEnginePublic }>(
        "/api/settings/hostinger-engine/tokens",
        { method: "POST", body: JSON.stringify({ label, apiToken }) }
      );
      esState.hostingerEngine = res.engine;
      esState.showAddHostingerToken = false;
      toast(`已验证并绑定「${res.entry.label}」，自动发现 ${res.entry.mailboxCount} 个邮箱`);
      await renderEmailSettingsSection();
    } catch (err) {
      toast(err instanceof Error ? err.message : "验证 Hostinger Token 失败");
    }
  });
  qs<HTMLButtonElement>("#esHostingerSyncNow", host)?.addEventListener("click", async () => {
    if (esState.syncingHostinger) return;
    esState.syncingHostinger = true;
    draw(host);
    try {
      const res = await api<{ summary?: string; engine?: HostingerEnginePublic }>("/api/settings/hostinger-engine/sync", {
        method: "POST",
        body: JSON.stringify({ days: 3 })
      });
      if (res.engine) esState.hostingerEngine = res.engine;
      toast(res.summary || "云端同步完成");
    } catch (err) {
      toast(err instanceof Error ? err.message : "云端同步失败");
    } finally {
      esState.syncingHostinger = false;
      draw(host);
    }
  });
  host.querySelectorAll<HTMLButtonElement>("[data-es-del-htok]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const id = btn.dataset.esDelHtok || "";
      const res = await api<{ engine: HostingerEnginePublic }>(`/api/settings/hostinger-engine/tokens/${encodeURIComponent(id)}`, { method: "DELETE" });
      esState.hostingerEngine = res.engine;
      toast("已移除该 Hostinger API Token");
      draw(host);
    });
  });

  // Tab 1: Mailboxes
  qs<HTMLButtonElement>("#esToggleAddMbx", host)?.addEventListener("click", () => {
    esState.editingMailboxId = "";
    esState.showAddMailbox = !esState.showAddMailbox;
    draw(host);
  });
  qs<HTMLButtonElement>("#esCancelAddMbx", host)?.addEventListener("click", () => {
    esState.showAddMailbox = false;
    esState.editingMailboxId = "";
    draw(host);
  });
  host.querySelectorAll<HTMLButtonElement>("[data-es-edit-mbx]").forEach((btn) => {
    btn.addEventListener("click", () => {
      esState.editingMailboxId = btn.dataset.esEditMbx || "";
      esState.showAddMailbox = false;
      draw(host);
      qs<HTMLElement>("#esAddMbxForm", host)?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    });
  });
  qs<HTMLSelectElement>("#esMbxProvider", host)?.addEventListener("change", (e) => {
    const pid = (e.target as HTMLSelectElement).value;
    const p = esState.presets.find((x) => x.id === pid);
    if (!p) return;
    const setV = (id: string, v: string) => { const el = qs<HTMLInputElement>(`#${id}`, host); if (el) el.value = v; };
    setV("esMbxSmtpHost", p.smtpHost);
    setV("esMbxSmtpPort", String(p.smtpPort));
    setV("esMbxImapHost", p.imapHost);
    setV("esMbxImapPort", String(p.imapPort));
    const tip = qs<HTMLElement>("#esPresetTip", host);
    if (tip) tip.textContent = `提示：${p.tip}`;
  });
  qs<HTMLButtonElement>("#esSubmitAddMbx", host)?.addEventListener("click", async () => {
    const email = qs<HTMLInputElement>("#esMbxEmail", host)?.value.trim() || "";
    if (!email || !email.includes("@")) { toast("请填写有效的邮箱地址"); return; }
    const payload = {
      email,
      displayName: qs<HTMLInputElement>("#esMbxName", host)?.value.trim() || "",
      provider: qs<HTMLSelectElement>("#esMbxProvider", host)?.value || "hostinger",
      purpose: qs<HTMLSelectElement>("#esMbxPurpose", host)?.value || "customer_reply",
      smtpHost: qs<HTMLInputElement>("#esMbxSmtpHost", host)?.value.trim() || "",
      smtpPort: Number(qs<HTMLInputElement>("#esMbxSmtpPort", host)?.value || 465),
      imapHost: qs<HTMLInputElement>("#esMbxImapHost", host)?.value.trim() || "",
      imapPort: Number(qs<HTMLInputElement>("#esMbxImapPort", host)?.value || 993),
      password: qs<HTMLInputElement>("#esMbxPass", host)?.value.trim() || "",
      notes: qs<HTMLInputElement>("#esMbxNotes", host)?.value.trim() || ""
    };
    try {
      if (esState.editingMailboxId) {
        const res = await api<{ mailboxes: CompanyMailbox[] }>(`/api/settings/mailboxes/${encodeURIComponent(esState.editingMailboxId)}`, {
          method: "PUT",
          body: JSON.stringify(payload)
        });
        esState.mailboxes = res.mailboxes || [];
        esState.editingMailboxId = "";
        toast(`已保存邮箱 ${email} 的修改`);
      } else {
        const res = await api<{ mailboxes: CompanyMailbox[] }>("/api/settings/mailboxes", {
          method: "POST",
          body: JSON.stringify(payload)
        });
        esState.mailboxes = res.mailboxes || [];
        esState.showAddMailbox = false;
        toast(`已添加邮箱账号 ${email}`);
      }
      draw(host);
    } catch (err) {
      toast(err instanceof Error ? err.message : "保存邮箱失败");
    }
  });
  host.querySelectorAll<HTMLButtonElement>("[data-es-toggle-mbx]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const id = btn.dataset.esToggleMbx || "";
      const enabled = btn.dataset.next === "1";
      const res = await api<{ mailboxes: CompanyMailbox[] }>(`/api/settings/mailboxes/${encodeURIComponent(id)}`, {
        method: "PUT",
        body: JSON.stringify({ enabled })
      });
      esState.mailboxes = res.mailboxes || [];
      toast(enabled ? "邮箱已启用" : "邮箱已停用");
      draw(host);
    });
  });
  host.querySelectorAll<HTMLButtonElement>("[data-es-del-mbx]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const id = btn.dataset.esDelMbx || "";
      const res = await api<{ mailboxes: CompanyMailbox[] }>(`/api/settings/mailboxes/${encodeURIComponent(id)}`, { method: "DELETE" });
      esState.mailboxes = res.mailboxes || [];
      toast("已删除邮箱账号");
      draw(host);
    });
  });

  // Tab 2: Muse Multi-Account
  qs<HTMLButtonElement>("#esToggleAddMuse", host)?.addEventListener("click", () => {
    esState.showAddMuseAcc = !esState.showAddMuseAcc;
    draw(host);
  });
  qs<HTMLButtonElement>("#esSubmitAddMuse", host)?.addEventListener("click", async () => {
    const name = qs<HTMLInputElement>("#esMuseName", host)?.value.trim() || "";
    if (!name) { toast("请填写 Muse 账号名称"); return; }
    const res = await api<{ account: MuseExternalAccount; config: MuseConfig }>("/api/muse-mail/accounts", {
      method: "POST",
      body: JSON.stringify({
        name,
        purpose: qs<HTMLSelectElement>("#esMusePurpose", host)?.value || "customer_reply",
        mailboxes: qs<HTMLInputElement>("#esMuseBoxes", host)?.value || ""
      })
    });
    esState.museConfig = res.config;
    esState.selectedMuseAccId = res.account.id;
    esState.showAddMuseAcc = false;
    toast(`已添加 Muse 账号「${res.account.name}」`);
    draw(host);
  });
  host.querySelectorAll<HTMLElement>("[data-es-sel-muse]").forEach((el) => {
    el.addEventListener("click", (e) => {
      if ((e.target as HTMLElement).closest("button")) return;
      esState.selectedMuseAccId = el.dataset.esSelMuse || "default";
      draw(host);
    });
  });
  host.querySelectorAll<HTMLButtonElement>("[data-es-toggle-muse]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const id = btn.dataset.esToggleMuse || "";
      const res = await api<{ config: MuseConfig }>(`/api/muse-mail/accounts/${encodeURIComponent(id)}`, {
        method: "PUT",
        body: JSON.stringify({ enabled: btn.dataset.next === "1" })
      });
      esState.museConfig = res.config;
      draw(host);
    });
  });
  host.querySelectorAll<HTMLButtonElement>("[data-es-del-muse]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const id = btn.dataset.esDelMuse || "";
      const res = await api<{ config: MuseConfig }>(`/api/muse-mail/accounts/${encodeURIComponent(id)}`, { method: "DELETE" });
      esState.museConfig = res.config;
      if (esState.selectedMuseAccId === id) esState.selectedMuseAccId = "default";
      draw(host);
    });
  });
  qs<HTMLButtonElement>("#esCopySecret", host)?.addEventListener("click", async () => {
    const val = qs<HTMLInputElement>("#esSecretInput", host)?.value || "";
    await navigator.clipboard.writeText(val);
    toast("已复制 X-Muse-Token");
  });
  qs<HTMLButtonElement>("#esRotateSecret", host)?.addEventListener("click", async () => {
    const url = esState.selectedMuseAccId === "default"
      ? "/api/muse-mail/config/rotate-token"
      : `/api/muse-mail/accounts/${encodeURIComponent(esState.selectedMuseAccId)}/rotate-token`;
    const res = await api<{ config: MuseConfig }>(url, { method: "POST" });
    esState.museConfig = res.config;
    toast("已重置密钥");
    draw(host);
  });

  // Tab 3: Reply Rules
  qs<HTMLInputElement>("#esAutoDraftToggle", host)?.addEventListener("change", async (e) => {
    const checked = Boolean((e.target as HTMLInputElement).checked);
    const res = await api<{ config: MuseConfig }>("/api/muse-mail/config", {
      method: "PUT",
      body: JSON.stringify({ autoDraftOnTakeover: checked })
    });
    esState.museConfig = res.config;
    toast(checked ? "已开启人工接管自动生成草稿" : "已关闭人工接管自动生成草稿");
  });
  qs<HTMLButtonElement>("#esToggleAddRule", host)?.addEventListener("click", () => {
    esState.showAddRule = !esState.showAddRule;
    draw(host);
  });
  qs<HTMLButtonElement>("#esSubmitAddRule", host)?.addEventListener("click", async () => {
    const name = qs<HTMLInputElement>("#esRuleName", host)?.value.trim() || "";
    if (!name) { toast("请填写规则名称"); return; }
    const res = await api<{ rules: MuseReplyRule[] }>("/api/muse-mail/reply-rules", {
      method: "POST",
      body: JSON.stringify({
        name,
        triggerKeywords: qs<HTMLInputElement>("#esRuleKw", host)?.value || "",
        requiredPoints: qs<HTMLTextAreaElement>("#esRuleReq", host)?.value || "",
        forbiddenPoints: qs<HTMLInputElement>("#esRuleForb", host)?.value || ""
      })
    });
    if (esState.museConfig) esState.museConfig.replyRules = res.rules;
    esState.showAddRule = false;
    toast("已新增回复规则");
    draw(host);
  });
  host.querySelectorAll<HTMLButtonElement>("[data-es-toggle-rule]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const id = btn.dataset.esToggleRule || "";
      const res = await api<{ rules: MuseReplyRule[] }>(`/api/muse-mail/reply-rules/${encodeURIComponent(id)}`, {
        method: "PUT",
        body: JSON.stringify({ enabled: btn.dataset.next === "1" })
      });
      if (esState.museConfig) esState.museConfig.replyRules = res.rules;
      draw(host);
    });
  });
  host.querySelectorAll<HTMLButtonElement>("[data-es-del-rule]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const id = btn.dataset.esDelRule || "";
      const res = await api<{ rules: MuseReplyRule[] }>(`/api/muse-mail/reply-rules/${encodeURIComponent(id)}`, { method: "DELETE" });
      if (esState.museConfig) esState.museConfig.replyRules = res.rules;
      draw(host);
    });
  });
}

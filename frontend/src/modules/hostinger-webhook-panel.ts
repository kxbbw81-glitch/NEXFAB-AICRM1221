// === CUSTOM: Hostinger Webhook & Suppression Center UI Panel ===
import { escapeHtml } from "./shared";
import { api, toast } from "./ui";

interface MailboxWebhookView {
  id: string;
  mailboxAddress: string;
  environment: "staging" | "production";
  hostingerWebhookId: string;
  secretMasked: string;
  status: "active" | "paused" | "disabled";
  lastDeliveryAt: string;
  lastFailureAt: string;
  failureCount24h: number;
  secretRotatedAt: string;
}

interface WebhookEventView {
  id: string;
  mailboxAddress: string;
  eventType: string;
  classifyStatus: string;
  mailType: string | null;
  classifyReason?: string;
  receivedAt: string;
  source: string;
  needsManualReview: boolean;
  spoofSuspect: boolean;
  payloadJson?: { data?: { from?: string; subject?: string } };
}

interface SuppressionView {
  id: string;
  emailNormalized: string;
  reason: string;
  line: string;
  effectiveHard: boolean;
  hitCount: number;
  lastSeenAt: string;
  feishuSynced: boolean;
  note: string;
}

interface WebhookHealthView {
  ok: boolean;
  status: string;
  classifierVersion: string;
  queueBacklog: number;
  deadLetterCount: number;
  latestEventAt: string;
  events24h: number;
  suppressionTotal: number;
  mailboxes: { total: number; active: number; paused: number; disabled: number };
  latencyMs: { p50: number; p95: number };
}

export async function mountHostingerWebhookPanel(container: HTMLElement) {
  container.innerHTML = `<div style="padding:18px;color:#64748b;font-size:12.5px;">正在加载 Hostinger Webhook 与抑制表数据…</div>`;
  try {
    const [health, mbRes, evRes, supRes] = await Promise.all([
      api<WebhookHealthView>("/api/v1/webhooks/hostinger/health"),
      api<{ mailboxes: MailboxWebhookView[] }>("/api/v1/webhooks/hostinger/mailboxes"),
      api<{ events: WebhookEventView[]; total: number }>("/api/v1/webhooks/hostinger/events?limit=30"),
      api<{ items: SuppressionView[]; total: number }>("/api/v1/suppression")
    ]);

    const mailboxes = mbRes.mailboxes || [];
    const events = evRes.events || [];
    const suppressions = supRes.items || [];
    const baseUrl = window.location.origin;

    container.innerHTML = `
      <div style="display:grid;gap:14px;">
        <div style="padding:12px 14px;border-radius:10px;border:1px solid #bfdbfe;background:#eff6ff;display:grid;gap:6px;">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
            <strong style="font-size:13px;color:#1e3a8a;">🔔 入站双通道已就绪（密钥仅展示前4后4掩码，明文永不落库）</strong>
            <div style="display:flex;gap:6px;">
              <button type="button" class="btn nf-xs-btn" id="hwReclassifyBtn">存量重分类</button>
              <button type="button" class="btn nf-xs-btn" id="hwRefreshBtn">刷新状态</button>
            </div>
          </div>
          <div style="font-size:12px;color:#1e40af;display:grid;gap:3px;">
            <div>① Hostinger Webhook 实时通道：<code>POST ${escapeHtml(baseUrl)}/api/v1/webhooks/hostinger/mail-received</code>（每箱独立 Bearer Secret，SHA-256 常量时间校验）</div>
            <div>② Muse 外部事件通道：<code>POST ${escapeHtml(baseUrl)}/api/muse/events</code>（与通道①并存，互不复用鉴权）</div>
          </div>
        </div>

        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(135px,1fr));gap:10px;">
          <div class="p0-kpi-card"><div class="p0-kpi-label">健康状态</div><div class="p0-kpi-val" style="color:${health.ok ? "#059669" : "#dc2626"};">${health.ok ? "健康" : "告警"}</div><div class="p0-kpi-sub">${escapeHtml(health.classifierVersion)}</div></div>
          <div class="p0-kpi-card"><div class="p0-kpi-label">已挂载邮箱</div><div class="p0-kpi-val">${health.mailboxes.active} / ${health.mailboxes.total}</div><div class="p0-kpi-sub">暂停 ${health.mailboxes.paused}</div></div>
          <div class="p0-kpi-card"><div class="p0-kpi-label">24h 接收事件</div><div class="p0-kpi-val">${health.events24h}</div><div class="p0-kpi-sub">队列积压 ${health.queueBacklog}</div></div>
          <div class="p0-kpi-card"><div class="p0-kpi-label">死信队列</div><div class="p0-kpi-val" style="color:${health.deadLetterCount > 0 ? "#dc2626" : "#0f172a"};">${health.deadLetterCount}</div><div class="p0-kpi-sub">支持一键幂等重放</div></div>
          <div class="p0-kpi-card"><div class="p0-kpi-label">抑制表总数</div><div class="p0-kpi-val">${health.suppressionTotal}</div><div class="p0-kpi-sub">退信/退订实时拦截</div></div>
          <div class="p0-kpi-card"><div class="p0-kpi-label">分类延迟 p50/p95</div><div class="p0-kpi-val">${health.latencyMs.p50} / ${health.latencyMs.p95}ms</div><div class="p0-kpi-sub">目标 p95 &lt; 15m</div></div>
        </div>

        <div style="border:1px solid var(--line,#e2e8f0);border-radius:10px;padding:12px;display:grid;gap:10px;">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
            <strong style="font-size:13px;">📬 邮箱 Webhook 注册表（Staging / Production 分环境）</strong>
          </div>
          <div style="display:grid;grid-template-columns:2fr 1fr 1.5fr 2fr auto;gap:8px;align-items:center;">
            <input type="text" id="hwRegEmail" placeholder="邮箱地址，如 test@staging.nexfab3d.com" />
            <select id="hwRegEnv">
              <option value="staging">staging</option>
              <option value="production">production</option>
            </select>
            <input type="text" id="hwRegHostId" placeholder="Hostinger Webhook ID (选填)" />
            <input type="password" id="hwRegSecret" autocomplete="new-password" placeholder="粘贴 Hostinger 一次性 Secret（留空自动生成）" />
            <button type="button" class="btn primary" id="hwRegSubmit">+ 注册/更新</button>
          </div>
          <div style="overflow-x:auto;">
            <table class="p0-table">
              <thead>
                <tr>
                  <th>邮箱</th><th>环境</th><th>Secret 掩码</th><th>状态</th><th>最近投递</th><th>24h失败</th><th style="text-align:right;">操作</th>
                </tr>
              </thead>
              <tbody>
                ${mailboxes.length ? mailboxes.map((b) => `
                  <tr>
                    <td><b>${escapeHtml(b.mailboxAddress)}</b></td>
                    <td><span class="mm-badge">${escapeHtml(b.environment)}</span></td>
                    <td><code>${escapeHtml(b.secretMasked)}</code></td>
                    <td><span class="mm-badge ${b.status === "active" ? "grade-A" : "paused"}">${escapeHtml(b.status)}</span></td>
                    <td style="font-size:11.5px;color:#64748b;">${b.lastDeliveryAt ? escapeHtml(b.lastDeliveryAt.slice(0, 19).replace("T", " ")) : "-"}</td>
                    <td>${b.failureCount24h || 0}</td>
                    <td style="text-align:right;white-space:nowrap;">
                      <button type="button" class="btn nf-xs-btn" data-hw-toggle="${escapeHtml(b.id)}" data-next="${b.status === "active" ? "paused" : "active"}">${b.status === "active" ? "暂停" : "启用"}</button>
                      <button type="button" class="btn nf-xs-btn" data-hw-rotate="${escapeHtml(b.id)}">轮换Secret</button>
                      <button type="button" class="btn btn-ghost danger nf-xs-btn" data-hw-del="${escapeHtml(b.id)}">删除</button>
                    </td>
                  </tr>
                `).join("") : `<tr><td colspan="7" style="text-align:center;color:#94a3b8;padding:16px;">暂未注册邮箱 Webhook（建议先注册 staging 5 箱验收，通过 P0 后再挂载生产 20 箱）</td></tr>`}
              </tbody>
            </table>
          </div>
        </div>

        <div style="border:1px solid var(--line,#e2e8f0);border-radius:10px;padding:12px;display:grid;gap:10px;">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
            <strong style="font-size:13px;">🚫 邮件抑制表（退信 / 退订 / 隔离 · 共 ${supRes.total || suppressions.length} 条）</strong>
            <div style="display:flex;gap:6px;flex-wrap:wrap;">
              <input type="text" id="hwSupEmail" placeholder="新增抑制邮箱" style="width:200px;" />
              <select id="hwSupReason">
                <option value="bounce_hard">硬退信 (bounce_hard)</option>
                <option value="bounce_soft">软退信 (bounce_soft)</option>
                <option value="unsubscribe">明确退订 (unsubscribe)</option>
                <option value="isolation">人工隔离 (isolation)</option>
                <option value="bad_address">坏地址 (bad_address)</option>
              </select>
              <button type="button" class="btn primary nf-xs-btn" id="hwSupAddBtn">+ 写入抑制表</button>
            </div>
          </div>
          <div style="overflow-x:auto;max-height:240px;overflow-y:auto;">
            <table class="p0-table">
              <thead><tr><th>邮箱</th><th>原因</th><th>生效拦截</th><th>命中次数</th><th>飞书双写</th><th>备注</th><th style="text-align:right;">操作</th></tr></thead>
              <tbody>
                ${suppressions.length ? suppressions.slice(0, 50).map((s) => `
                  <tr>
                    <td><b>${escapeHtml(s.emailNormalized)}</b></td>
                    <td><span class="mm-badge">${escapeHtml(s.reason)}</span></td>
                    <td>${s.effectiveHard ? `<span style="color:#dc2626;font-weight:700;">硬拦截</span>` : `<span style="color:#d97706;">软观察</span>`}</td>
                    <td>${s.hitCount}</td>
                    <td>${s.feishuSynced ? "✅ 已同步" : "⏳ 待对账"}</td>
                    <td style="font-size:11.5px;color:#64748b;max-width:260px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="${escapeHtml(s.note)}">${escapeHtml(s.note || "-")}</td>
                    <td style="text-align:right;"><button type="button" class="btn btn-ghost danger nf-xs-btn" data-hw-sup-del="${escapeHtml(s.id)}">移除</button></td>
                  </tr>
                `).join("") : `<tr><td colspan="7" style="text-align:center;color:#94a3b8;padding:14px;">抑制表暂无记录</td></tr>`}
              </tbody>
            </table>
          </div>
        </div>

        <div style="border:1px solid var(--line,#e2e8f0);border-radius:10px;padding:12px;display:grid;gap:10px;">
          <strong style="font-size:13px;">📥 最近 Webhook 原始事件（共 ${evRes.total || events.length} 条，bodyUrl 已脱敏）</strong>
          <div style="overflow-x:auto;max-height:240px;overflow-y:auto;">
            <table class="p0-table">
              <thead><tr><th>时间</th><th>收件箱</th><th>分类</th><th>状态</th><th>来源</th><th>发件人 / 主题</th><th style="text-align:right;">操作</th></tr></thead>
              <tbody>
                ${events.length ? events.map((e) => `
                  <tr>
                    <td style="font-size:11.5px;white-space:nowrap;">${escapeHtml((e.receivedAt || "").slice(5, 19).replace("T", " "))}</td>
                    <td style="font-size:11.5px;">${escapeHtml(e.mailboxAddress)}</td>
                    <td><span class="mm-badge">${escapeHtml(e.mailType || "pending")}</span>${e.needsManualReview ? ` <span class="mm-badge paused">待复核</span>` : ""}</td>
                    <td>${escapeHtml(e.classifyStatus)}</td>
                    <td style="font-size:11px;color:#64748b;">${escapeHtml(e.source)}</td>
                    <td style="font-size:11.5px;max-width:280px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(String(e.payloadJson?.data?.from || ""))} — ${escapeHtml(String(e.payloadJson?.data?.subject || ""))}</td>
                    <td style="text-align:right;">
                      ${e.classifyStatus === "dead_letter" || e.classifyStatus === "failed" ? `<button type="button" class="btn nf-xs-btn" data-hw-replay="${escapeHtml(e.id)}">重放</button>` : `<span style="color:#94a3b8;font-size:11px;">-</span>`}
                    </td>
                  </tr>
                `).join("") : `<tr><td colspan="7" style="text-align:center;color:#94a3b8;padding:14px;">暂无 Webhook 事件</td></tr>`}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    `;

    container.querySelector("#hwRefreshBtn")?.addEventListener("click", () => {
      void mountHostingerWebhookPanel(container);
    });
    container.querySelector("#hwReclassifyBtn")?.addEventListener("click", async () => {
      try {
        const res = await api<{ scanned: number; changedCount: number }>("/api/v1/webhooks/hostinger/reclassify", { method: "POST" });
        toast(`存量重分类完成：扫描 ${res.scanned} 条，变更 ${res.changedCount} 条`, "ok");
        void mountHostingerWebhookPanel(container);
      } catch (err) {
        toast(err instanceof Error ? err.message : "重分类失败", "error");
      }
    });
    container.querySelector("#hwRegSubmit")?.addEventListener("click", async () => {
      const mailboxAddress = (container.querySelector("#hwRegEmail") as HTMLInputElement | null)?.value.trim() || "";
      const environment = (container.querySelector("#hwRegEnv") as HTMLSelectElement | null)?.value || "staging";
      const hostingerWebhookId = (container.querySelector("#hwRegHostId") as HTMLInputElement | null)?.value.trim() || "";
      const secret = (container.querySelector("#hwRegSecret") as HTMLInputElement | null)?.value.trim() || "";
      if (!mailboxAddress) { toast("请填写邮箱地址", "error"); return; }
      try {
        const res = await api<{ secretOnce?: string }>("/api/v1/webhooks/hostinger/mailboxes", {
          method: "POST",
          body: JSON.stringify({ mailboxAddress, environment, hostingerWebhookId, ...(secret ? { secret } : {}) })
        });
        toast(res.secretOnce ? `已注册！一次性 Secret 已生成（请立即妥善保存，关闭后不再明文展示）` : "邮箱 Webhook 已注册/更新", "ok");
        void mountHostingerWebhookPanel(container);
      } catch (err) {
        toast(err instanceof Error ? err.message : "注册失败", "error");
      }
    });
    container.querySelectorAll<HTMLButtonElement>("[data-hw-toggle]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const id = btn.dataset.hwToggle || "";
        const status = btn.dataset.next || "paused";
        try {
          await api(`/api/v1/webhooks/hostinger/mailboxes/${encodeURIComponent(id)}`, {
            method: "PATCH",
            body: JSON.stringify({ status })
          });
          toast(`状态已切换为 ${status}`, "ok");
          void mountHostingerWebhookPanel(container);
        } catch (err) {
          toast(err instanceof Error ? err.message : "操作失败", "error");
        }
      });
    });
    container.querySelectorAll<HTMLButtonElement>("[data-hw-rotate]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const id = btn.dataset.hwRotate || "";
        const customSecret = window.prompt("粘贴 Hostinger regenerate-secret 返回的新 Secret（留空则由 CRM 生成新 Secret）：", "");
        if (customSecret === null) return;
        try {
          const res = await api<{ rotatedSecretOnce?: string }>(
            `/api/v1/webhooks/hostinger/mailboxes/${encodeURIComponent(id)}/rotate-secret`,
            { method: "POST", body: JSON.stringify(customSecret.trim() ? { secret: customSecret.trim() } : {}) }
          );
          toast(res.rotatedSecretOnce ? "密钥已轮换（新哈希已生效）" : "已同步新 Secret 哈希", "ok");
          void mountHostingerWebhookPanel(container);
        } catch (err) {
          toast(err instanceof Error ? err.message : "轮换失败", "error");
        }
      });
    });
    container.querySelectorAll<HTMLButtonElement>("[data-hw-del]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const id = btn.dataset.hwDel || "";
        if (!window.confirm("确认删除该邮箱 Webhook 注册？删除后该邮箱的入站回调将返回 401。")) return;
        try {
          await api(`/api/v1/webhooks/hostinger/mailboxes/${encodeURIComponent(id)}`, { method: "DELETE" });
          toast("已删除", "ok");
          void mountHostingerWebhookPanel(container);
        } catch (err) {
          toast(err instanceof Error ? err.message : "删除失败", "error");
        }
      });
    });
    container.querySelector("#hwSupAddBtn")?.addEventListener("click", async () => {
      const email = (container.querySelector("#hwSupEmail") as HTMLInputElement | null)?.value.trim() || "";
      const reason = (container.querySelector("#hwSupReason") as HTMLSelectElement | null)?.value || "isolation";
      if (!email) { toast("请填写抑制邮箱", "error"); return; }
      try {
        await api("/api/v1/suppression", { method: "POST", body: JSON.stringify({ email, reason, note: "管理员手工写入" }) });
        toast("已写入抑制表并隔离关联线索", "ok");
        void mountHostingerWebhookPanel(container);
      } catch (err) {
        toast(err instanceof Error ? err.message : "写入失败", "error");
      }
    });
    container.querySelectorAll<HTMLButtonElement>("[data-hw-sup-del]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const id = btn.dataset.hwSupDel || "";
        if (!window.confirm("确认移出抑制表？")) return;
        try {
          await api(`/api/v1/suppression/${encodeURIComponent(id)}`, { method: "DELETE" });
          toast("已移出抑制表", "ok");
          void mountHostingerWebhookPanel(container);
        } catch (err) {
          toast(err instanceof Error ? err.message : "移除失败", "error");
        }
      });
    });
    container.querySelectorAll<HTMLButtonElement>("[data-hw-replay]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const id = btn.dataset.hwReplay || "";
        try {
          await api(`/api/v1/webhooks/hostinger/events/${encodeURIComponent(id)}/replay`, { method: "POST" });
          toast("死信事件已幂等重放完成", "ok");
          void mountHostingerWebhookPanel(container);
        } catch (err) {
          toast(err instanceof Error ? err.message : "重放失败", "error");
        }
      });
    });
  } catch (err) {
    container.innerHTML = `<div style="padding:16px;color:#dc2626;font-size:12.5px;">加载失败：${escapeHtml(err instanceof Error ? err.message : String(err))}</div>`;
  }
}

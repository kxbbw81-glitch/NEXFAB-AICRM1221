// === CUSTOM: CRM Real-Time Notification Sound Engine (Web Audio API + Desktop Notification + Delta Watchers) ===
import { api, toast } from "./ui";

export type SoundKind = "message" | "mail" | "reminder" | "urgent";
export type SoundTheme = "chime" | "soft" | "biz";

export interface SoundNotifierPrefs {
  enabled: boolean;
  volume: number; // 0..1
  theme: SoundTheme;
  desktopNotify: boolean;
  channels: {
    message: boolean;
    mail: boolean;
    reminder: boolean;
  };
}

const STORAGE_KEY = "nexfab_crm_sound_prefs_v1";
const DEFAULT_PREFS: SoundNotifierPrefs = {
  enabled: true,
  volume: 0.7,
  theme: "chime",
  desktopNotify: false,
  channels: {
    message: true,
    mail: true,
    reminder: true
  }
};

let audioCtx: AudioContext | null = null;
let unlocked = false;
let initialized = false;
const lastPlayedAt: Record<SoundKind, number> = {
  message: 0,
  mail: 0,
  reminder: 0,
  urgent: 0
};

export function loadSoundPrefs(): SoundNotifierPrefs {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PREFS, channels: { ...DEFAULT_PREFS.channels } };
    const parsed = JSON.parse(raw) as Partial<SoundNotifierPrefs>;
    return {
      enabled: parsed.enabled !== false,
      volume: typeof parsed.volume === "number" ? Math.min(1, Math.max(0, parsed.volume)) : DEFAULT_PREFS.volume,
      theme: parsed.theme === "soft" || parsed.theme === "biz" ? parsed.theme : "chime",
      desktopNotify: Boolean(parsed.desktopNotify),
      channels: {
        message: parsed.channels?.message !== false,
        mail: parsed.channels?.mail !== false,
        reminder: parsed.channels?.reminder !== false
      }
    };
  } catch {
    return { ...DEFAULT_PREFS, channels: { ...DEFAULT_PREFS.channels } };
  }
}

export function saveSoundPrefs(next: SoundNotifierPrefs): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore quota errors
  }
}

function ensureAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!audioCtx) audioCtx = new Ctx();
  if (audioCtx.state === "suspended") {
    void audioCtx.resume().catch(() => undefined);
  }
  return audioCtx;
}

function attachUnlockListeners() {
  if (unlocked || typeof window === "undefined") return;
  const unlock = () => {
    unlocked = true;
    ensureAudioContext();
    window.removeEventListener("pointerdown", unlock, true);
    window.removeEventListener("keydown", unlock, true);
  };
  window.addEventListener("pointerdown", unlock, true);
  window.addEventListener("keydown", unlock, true);
}

interface ToneStep {
  freq: number;
  startOffset: number;
  duration: number;
  type: OscillatorType;
  gainScale?: number;
}

function getTonePattern(kind: SoundKind, theme: SoundTheme): ToneStep[] {
  if (theme === "soft") {
    if (kind === "mail") {
      return [
        { freq: 587.33, startOffset: 0, duration: 0.14, type: "sine", gainScale: 0.7 },
        { freq: 880, startOffset: 0.11, duration: 0.22, type: "sine", gainScale: 0.85 }
      ];
    }
    if (kind === "reminder") {
      return [
        { freq: 659.25, startOffset: 0, duration: 0.14, type: "sine", gainScale: 0.75 },
        { freq: 659.25, startOffset: 0.18, duration: 0.18, type: "sine", gainScale: 0.85 }
      ];
    }
    return [
      { freq: 523.25, startOffset: 0, duration: 0.12, type: "sine", gainScale: 0.7 },
      { freq: 783.99, startOffset: 0.09, duration: 0.18, type: "sine", gainScale: 0.85 }
    ];
  }

  if (theme === "biz") {
    if (kind === "mail") {
      return [
        { freq: 783.99, startOffset: 0, duration: 0.09, type: "triangle", gainScale: 0.75 },
        { freq: 987.77, startOffset: 0.09, duration: 0.09, type: "triangle", gainScale: 0.8 },
        { freq: 1174.66, startOffset: 0.18, duration: 0.16, type: "triangle", gainScale: 0.85 }
      ];
    }
    if (kind === "reminder") {
      return [
        { freq: 880, startOffset: 0, duration: 0.11, type: "triangle", gainScale: 0.8 },
        { freq: 1108.73, startOffset: 0.14, duration: 0.16, type: "triangle", gainScale: 0.85 }
      ];
    }
    return [
      { freq: 880, startOffset: 0, duration: 0.09, type: "triangle", gainScale: 0.75 },
      { freq: 1318.51, startOffset: 0.09, duration: 0.14, type: "triangle", gainScale: 0.85 }
    ];
  }

  // Default: chime (crisp pleasant notification bell)
  switch (kind) {
    case "mail":
      return [
        { freq: 783.99, startOffset: 0, duration: 0.11, type: "sine", gainScale: 0.8 },
        { freq: 987.77, startOffset: 0.1, duration: 0.11, type: "sine", gainScale: 0.85 },
        { freq: 1318.51, startOffset: 0.2, duration: 0.24, type: "sine", gainScale: 0.9 }
      ];
    case "reminder":
      return [
        { freq: 880, startOffset: 0, duration: 0.13, type: "sine", gainScale: 0.85 },
        { freq: 880, startOffset: 0.18, duration: 0.2, type: "sine", gainScale: 0.9 }
      ];
    case "urgent":
      return [
        { freq: 659.25, startOffset: 0, duration: 0.13, type: "triangle", gainScale: 0.9 },
        { freq: 523.25, startOffset: 0.15, duration: 0.2, type: "triangle", gainScale: 0.9 }
      ];
    default: // message
      return [
        { freq: 1046.5, startOffset: 0, duration: 0.11, type: "sine", gainScale: 0.8 },
        { freq: 1318.51, startOffset: 0.1, duration: 0.2, type: "sine", gainScale: 0.9 }
      ];
  }
}

export function playNotificationSound(
  kind: SoundKind = "message",
  options?: { force?: boolean; title?: string; body?: string }
): boolean {
  const prefs = loadSoundPrefs();
  if (!options?.force) {
    if (!prefs.enabled || prefs.volume <= 0.01) return false;
    if (kind === "message" && !prefs.channels.message) return false;
    if (kind === "mail" && !prefs.channels.mail) return false;
    if (kind === "reminder" && !prefs.channels.reminder) return false;
    // 3s anti-spam cooldown per channel
    const now = Date.now();
    if (now - (lastPlayedAt[kind] || 0) < 3000) return false;
    lastPlayedAt[kind] = now;
  }

  // Optional browser desktop notification when tab is backgrounded
  if (
    !options?.force &&
    prefs.desktopNotify &&
    options?.title &&
    typeof Notification !== "undefined" &&
    Notification.permission === "granted" &&
    document.visibilityState !== "visible"
  ) {
    try {
      new Notification(options.title, {
        body: options.body || "请切换到 NexFab CRM 查看最新提醒",
        silent: true
      });
    } catch {
      // ignore
    }
  }

  const ctx = ensureAudioContext();
  if (!ctx) return false;

  try {
    const now = ctx.currentTime + 0.01;
    const baseGain = Math.min(0.45, Math.max(0.02, prefs.volume * 0.35));
    const steps = getTonePattern(kind, prefs.theme);

    for (const step of steps) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = step.type;
      osc.frequency.setValueAtTime(step.freq, now + step.startOffset);

      const peak = baseGain * (step.gainScale ?? 1);
      gain.gain.setValueAtTime(0.0001, now + step.startOffset);
      gain.gain.exponentialRampToValueAtTime(peak, now + step.startOffset + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + step.startOffset + step.duration);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + step.startOffset);
      osc.stop(now + step.startOffset + step.duration + 0.02);
    }
    return true;
  } catch {
    return false;
  }
}

function parseBadgeInt(el: Element | null): number {
  if (!el) return 0;
  if ((el as HTMLElement).hidden) return 0;
  const n = Number(String(el.textContent || "").replace(/[^\d]/g, ""));
  return Number.isFinite(n) ? n : 0;
}

function renderTopbarSoundIcon(btn: HTMLButtonElement, enabled: boolean) {
  btn.title = enabled ? "提醒提示音：已开启（点击设置或静音）" : "提醒提示音：已静音（点击开启）";
  btn.setAttribute("aria-label", btn.title);
  btn.style.opacity = enabled ? "1" : "0.55";
  btn.innerHTML = enabled
    ? `<svg width="17" height="17" viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M11 5L6 9H2v6h4l5 4V5z"/><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" d="M15.54 8.46a5 5 0 0 1 0 7.07M19.07 4.93a10 10 0 0 1 0 14.14"/></svg>`
    : `<svg width="17" height="17" viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M11 5L6 9H2v6h4l5 4V5z"/><line x1="23" y1="9" x2="17" y2="15" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><line x1="17" y1="9" x2="23" y2="15" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>`;
}

function toggleSoundPopover(anchorBtn: HTMLButtonElement) {
  const existing = document.getElementById("nfSoundPopover");
  if (existing) {
    existing.remove();
    return;
  }

  const prefs = loadSoundPrefs();
  const rect = anchorBtn.getBoundingClientRect();
  const pop = document.createElement("div");
  pop.id = "nfSoundPopover";
  pop.style.cssText = `
    position: fixed;
    top: ${Math.round(rect.bottom + 8)}px;
    right: ${Math.max(12, Math.round(window.innerWidth - rect.right))}px;
    width: 290px;
    background: #ffffff;
    border: 1px solid #e2e8f0;
    border-radius: 12px;
    box-shadow: 0 12px 32px rgba(15, 23, 42, 0.16);
    padding: 14px;
    z-index: 9999;
    font-size: 12.5px;
    color: #0f172a;
    display: grid;
    gap: 10px;
  `;

  pop.innerHTML = `
    <div style="display:flex;align-items:center;justify-content:space-between;">
      <strong style="font-size:13px;">🔔 消息与推送提示音</strong>
      <label style="display:inline-flex;align-items:center;gap:6px;cursor:pointer;font-weight:600;">
        <input type="checkbox" id="nfSoundEnabled" ${prefs.enabled ? "checked" : ""} />
        <span>${prefs.enabled ? "已开启" : "已静音"}</span>
      </label>
    </div>

    <div style="display:grid;gap:4px;">
      <div style="display:flex;justify-content:space-between;color:#475569;font-size:12px;">
        <span>音量</span>
        <span id="nfSoundVolLabel">${Math.round(prefs.volume * 100)}%</span>
      </div>
      <input type="range" id="nfSoundVol" min="0" max="100" value="${Math.round(prefs.volume * 100)}" />
    </div>

    <div style="display:grid;gap:4px;">
      <span style="color:#475569;font-size:12px;">提示音色</span>
      <select id="nfSoundTheme" style="padding:5px 8px;border:1px solid #cbd5e1;border-radius:6px;font-size:12px;">
        <option value="chime" ${prefs.theme === "chime" ? "selected" : ""}>清脆铃声（推荐）</option>
        <option value="soft" ${prefs.theme === "soft" ? "selected" : ""}>轻柔水滴</option>
        <option value="biz" ${prefs.theme === "biz" ? "selected" : ""}>商务短音</option>
      </select>
    </div>

    <div style="display:grid;gap:6px;padding-top:4px;border-top:1px solid #f1f5f9;">
      <label style="display:flex;align-items:center;gap:6px;cursor:pointer;"><input type="checkbox" id="nfChMsg" ${prefs.channels.message ? "checked" : ""} /> 站内消息 / WhatsApp 来信</label>
      <label style="display:flex;align-items:center;gap:6px;cursor:pointer;"><input type="checkbox" id="nfChMail" ${prefs.channels.mail ? "checked" : ""} /> 新客户邮件 / 待回复推送</label>
      <label style="display:flex;align-items:center;gap:6px;cursor:pointer;"><input type="checkbox" id="nfChRem" ${prefs.channels.reminder ? "checked" : ""} /> 待办 / 到期提醒 / 审批通知</label>
      <label style="display:flex;align-items:center;gap:6px;cursor:pointer;"><input type="checkbox" id="nfDesktopNotif" ${prefs.desktopNotify ? "checked" : ""} /> 后台时弹出桌面通知</label>
    </div>

    <div style="display:flex;gap:6px;justify-content:space-between;padding-top:4px;">
      <button type="button" class="btn nf-xs-btn" id="nfTestMsg">试听消息音</button>
      <button type="button" class="btn nf-xs-btn" id="nfTestMail">试听邮件音</button>
      <button type="button" class="btn nf-xs-btn" id="nfTestRem">试听提醒音</button>
    </div>
  `;

  document.body.appendChild(pop);

  const syncSave = () => {
    const enabled = (pop.querySelector("#nfSoundEnabled") as HTMLInputElement).checked;
    const volume = Number((pop.querySelector("#nfSoundVol") as HTMLInputElement).value) / 100;
    const theme = (pop.querySelector("#nfSoundTheme") as HTMLSelectElement).value as SoundTheme;
    const desktopNotify = (pop.querySelector("#nfDesktopNotif") as HTMLInputElement).checked;
    const next: SoundNotifierPrefs = {
      enabled,
      volume,
      theme,
      desktopNotify,
      channels: {
        message: (pop.querySelector("#nfChMsg") as HTMLInputElement).checked,
        mail: (pop.querySelector("#nfChMail") as HTMLInputElement).checked,
        reminder: (pop.querySelector("#nfChRem") as HTMLInputElement).checked
      }
    };
    saveSoundPrefs(next);
    renderTopbarSoundIcon(anchorBtn, enabled);
    const volLabel = pop.querySelector("#nfSoundVolLabel");
    if (volLabel) volLabel.textContent = `${Math.round(volume * 100)}%`;
  };

  pop.querySelector("#nfSoundEnabled")?.addEventListener("change", syncSave);
  pop.querySelector("#nfSoundVol")?.addEventListener("input", syncSave);
  pop.querySelector("#nfSoundTheme")?.addEventListener("change", () => {
    syncSave();
    playNotificationSound("message", { force: true });
  });
  pop.querySelector("#nfChMsg")?.addEventListener("change", syncSave);
  pop.querySelector("#nfChMail")?.addEventListener("change", syncSave);
  pop.querySelector("#nfChRem")?.addEventListener("change", syncSave);
  pop.querySelector("#nfDesktopNotif")?.addEventListener("change", async (e) => {
    const chk = e.currentTarget as HTMLInputElement;
    if (chk.checked && typeof Notification !== "undefined" && Notification.permission !== "granted") {
      const perm = await Notification.requestPermission().catch(() => "denied");
      if (perm !== "granted") {
        chk.checked = false;
        toast("浏览器未授予桌面通知权限，已仅保留提示音", "error");
      }
    }
    syncSave();
  });

  pop.querySelector("#nfTestMsg")?.addEventListener("click", () => playNotificationSound("message", { force: true }));
  pop.querySelector("#nfTestMail")?.addEventListener("click", () => playNotificationSound("mail", { force: true }));
  pop.querySelector("#nfTestRem")?.addEventListener("click", () => playNotificationSound("reminder", { force: true }));

  const closeOnOutside = (ev: MouseEvent) => {
    if (!pop.contains(ev.target as Node) && ev.target !== anchorBtn && !anchorBtn.contains(ev.target as Node)) {
      pop.remove();
      document.removeEventListener("mousedown", closeOnOutside, true);
    }
  };
  window.setTimeout(() => document.addEventListener("mousedown", closeOnOutside, true), 0);
}

export function initSoundNotifier(): void {
  if (initialized || typeof window === "undefined") return;
  initialized = true;
  attachUnlockListeners();

  // 1. Bind topbar sound button
  const btn = document.getElementById("soundToggleButton") as HTMLButtonElement | null;
  if (btn) {
    renderTopbarSoundIcon(btn, loadSoundPrefs().enabled);
    btn.addEventListener("click", () => toggleSoundPopover(btn));
  }

  // 2. Observe topbar notification bell & todo badges for real-time increases (skip initial load)
  const watchBadge = (
    elementId: string,
    kind: SoundKind,
    label: string
  ) => {
    const el = document.getElementById(elementId);
    if (!el) return;
    let prev = parseBadgeInt(el);
    let armed = false;
    window.setTimeout(() => {
      prev = parseBadgeInt(el);
      armed = true;
    }, 4000);

    const observer = new MutationObserver(() => {
      const curr = parseBadgeInt(el);
      if (armed && curr > prev) {
        const diff = curr - prev;
        playNotificationSound(kind, {
          title: `NexFab CRM · ${label}`,
          body: `新增 ${diff} 条${label}（当前未处理 ${curr} 条）`
        });
      }
      prev = curr;
    });
    observer.observe(el, { childList: true, characterData: true, subtree: true, attributes: true });
  };

  watchBadge("notificationBellBadge", "message", "新消息通知");
  watchBadge("topTodoCount", "reminder", "待办与提醒事项");

  // 3. Poll customer pending-reply email count every 30s (only when logged in)
  let prevMailPending: number | null = null;
  const pollMailPending = async () => {
    if (!localStorage.getItem("token") && !document.cookie.includes("token=")) return;
    try {
      const res = await api<{ pendingCount?: number }>("/api/mail/pending-reply/count");
      const curr = typeof res?.pendingCount === "number" ? res.pendingCount : 0;
      if (prevMailPending !== null && curr > prevMailPending) {
        const diff = curr - prevMailPending;
        playNotificationSound("mail", {
          title: "NexFab CRM · 收到新客户邮件",
          body: `待回复客户邮件新增 ${diff} 封（当前共 ${curr} 封待回复）`
        });
        toast(`📩 收到 ${diff} 封新客户邮件（待回复 ${curr} 封）`, "ok");
      }
      prevMailPending = curr;
    } catch {
      // ignore unauthenticated or transient errors
    }
  };

  window.setTimeout(() => void pollMailPending(), 5000);
  window.setInterval(() => void pollMailPending(), 30_000);
}

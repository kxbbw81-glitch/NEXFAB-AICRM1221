/**
 * Staging 验收测试套件（§8 用例 1~12 + 50 封分类准确率基准 ≥95% + 自动邮件进待回复 = 0）
 * 运行方式：npx tsx src/hostinger-webhook-test.ts
 */
import assert from "node:assert/strict";
import http from "node:http";
import { app } from "./server.js";
import { signToken } from "./auth.js";
import { getStore } from "./store.js";
import { classifyInboundMail, type MailType } from "./muse-mail-classifier.js";
import {
  resetHostingerWebhookRuntimeState,
  setHostingerWebhookTestHooks
} from "./routes/hostinger-webhook.js";

process.env.NODE_ENV = "test";
process.env.CRM_STORE = "memory";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function waitForEventDone(baseUrl: string, authToken: string, eventId: string, timeoutMs = 4000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const res = await fetch(`${baseUrl}/api/v1/webhooks/hostinger/events?limit=100`, {
      headers: { Authorization: `Bearer ${authToken}` }
    });
    const data = (await res.json()) as { events: Array<Record<string, unknown>> };
    const hit = data.events.find((e) => e.id === eventId);
    if (hit && (hit.classifyStatus === "done" || hit.classifyStatus === "dead_letter")) return hit;
    await sleep(60);
  }
  throw new Error(`Timed out waiting for event ${eventId}`);
}

async function run() {
  resetHostingerWebhookRuntimeState();
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    const store = getStore();
    const admin = store.users.find((u) => u.role === "super_admin" || u.role === "admin") || store.users[0];
    assert.ok(admin, "admin user must exist in memory store");
    const adminToken = signToken({
      id: admin.id,
      email: admin.email,
      name: admin.name,
      role: admin.role,
      teamId: admin.teamId
    });

    const feishuSyncedEmails: string[] = [];
    setHostingerWebhookTestHooks({
      retryDelaysMs: [20, 20],
      feishuSyncHandler: async (rec) => {
        feishuSyncedEmails.push(rec.emailNormalized);
        return { ok: true };
      }
    });

    // Register test@staging.nexfab3d.com webhook
    const regResp = await fetch(`${baseUrl}/api/v1/webhooks/hostinger/mailboxes`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        mailboxAddress: "test@staging.nexfab3d.com",
        environment: "staging",
        hostingerWebhookId: "wh_staging_001"
      })
    });
    assert.equal(regResp.status, 201);
    const regJson = (await regResp.json()) as { mailbox: { id: string; secretMasked: string }; secretOnce: string };
    const mailboxId = regJson.mailbox.id;
    let currentSecret = regJson.secretOnce;
    assert.ok(currentSecret.startsWith("hwh_"));
    assert.ok(regJson.mailbox.secretMasked.includes("****"));
    assert.ok(!regJson.mailbox.secretMasked.includes(currentSecret));

    // === Case 1: Test Webhook Delivery ===
    const c1 = await fetch(`${baseUrl}/api/v1/webhooks/hostinger/mail-received`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${currentSecret}`,
        "User-Agent": "Hostinger-Mail-Webhook/1.0",
        "x-correlation-id": "corr-case-1"
      },
      body: JSON.stringify({
        id: "dlv-case-1",
        event: "message.received",
        timestamp: new Date().toISOString(),
        data: {
          eventId: "",
          mailboxAddress: "test@staging.nexfab3d.com",
          messageId: "<test-1@example.com>",
          from: "Hostinger Test <test@example.com>",
          subject: "Test Webhook Delivery",
          plainBody: "This is a test webhook delivery.",
          bodyUrl: "https://signed.hostinger.com/eml/secret?Expires=999999&Signature=TOPSECRET"
        }
      })
    });
    assert.equal(c1.status, 200);
    const c1Json = (await c1.json()) as { ok: boolean; duplicate: boolean; eventRecordId: string };
    assert.equal(c1Json.duplicate, false);
    const ev1 = await waitForEventDone(baseUrl, adminToken, c1Json.eventRecordId);
    assert.equal(ev1.mailType, "test");
    assert.equal(ev1.bodyUrlRedacted, true);
    assert.ok(!JSON.stringify(ev1).includes("TOPSECRET"), "Case 12: bodyUrl signed link must NEVER appear");
    console.log("  [PASS] Case 1 & 12: Test delivery -> mail_type=test & bodyUrl redacted");

    // === Case 2: Human email -> pending reply ===
    const c2 = await fetch(`${baseUrl}/api/v1/webhooks/hostinger/mail-received`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${currentSecret}`,
        "User-Agent": "Hostinger-Mail-Webhook/1.0"
      },
      body: JSON.stringify({
        id: "dlv-case-2",
        event: "message.received",
        timestamp: new Date().toISOString(),
        data: {
          eventId: "evt-human-001",
          mailboxAddress: "test@staging.nexfab3d.com",
          messageId: "<human-001@buyer-eu.de>",
          from: "Klaus Weber <klaus@buyer-eu.de>",
          subject: "Re: PAHT-CF 1.75mm quotation request",
          plainBody: "Hi team, please quote FOB price for 500 spools of PAHT-CF 1.75mm 1kg with TDS.",
          bodyUrl: "https://signed.hostinger.com/eml/human?Expires=12345&Signature=SHOULD_REDACT"
        }
      })
    });
    assert.equal(c2.status, 200);
    const c2Json = (await c2.json()) as { eventRecordId: string };
    const ev2 = await waitForEventDone(baseUrl, adminToken, c2Json.eventRecordId);
    assert.equal(ev2.mailType, "human");
    assert.ok(ev2.threadId, "human email must create/update Muse thread");
    const pendingResp = await fetch(`${baseUrl}/api/mail/pending-reply/count`, {
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    const pendingJson = (await pendingResp.json()) as { pendingCount: number };
    assert.ok(pendingJson.pendingCount >= 1, "human email must enter pending-reply count");
    console.log(`  [PASS] Case 2: Human email -> thread created & pendingCount=${pendingJson.pendingCount}`);

    // === Case 3: Hard Bounce DSN -> suppression + Feishu sync ===
    const c3 = await fetch(`${baseUrl}/api/v1/webhooks/hostinger/mail-received`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${currentSecret}`,
        "User-Agent": "Hostinger-Mail-Webhook/1.0"
      },
      body: JSON.stringify({
        id: "dlv-case-3",
        event: "message.received",
        timestamp: new Date().toISOString(),
        data: {
          eventId: "evt-bounce-001",
          mailboxAddress: "test@staging.nexfab3d.com",
          messageId: "<dsn-001@mail.hostinger.com>",
          from: "Mail Delivery System <MAILER-DAEMON@mail.hostinger.com>",
          subject: "Undelivered Mail Returned to Sender",
          plainBody:
            "This is the mail system.\nFinal-Recipient: rfc822; invalid.user@dead-domain.example\nAction: failed\nStatus: 5.1.1\nDiagnostic-Code: smtp; 550 5.1.1 User unknown"
        }
      })
    });
    assert.equal(c3.status, 200);
    const c3Json = (await c3.json()) as { eventRecordId: string };
    const ev3 = await waitForEventDone(baseUrl, adminToken, c3Json.eventRecordId);
    assert.equal(ev3.mailType, "bounce");
    const supCheck = await fetch(
      `${baseUrl}/api/v1/suppression/check?email=invalid.user@dead-domain.example`,
      { headers: { Authorization: `Bearer ${adminToken}` } }
    );
    const supJson = (await supCheck.json()) as { suppressed: boolean; entry: { reason: string; feishuSynced: boolean } };
    assert.equal(supJson.suppressed, true);
    assert.equal(supJson.entry.reason, "bounce_hard");
    assert.equal(supJson.entry.feishuSynced, true);
    assert.ok(feishuSyncedEmails.includes("invalid.user@dead-domain.example"));
    console.log("  [PASS] Case 3: Bounce DSN -> original recipient in suppression + Feishu synced");

    // === Case 4: Auto-reply -> NOT in pending reply ===
    const pendingBefore4 = pendingJson.pendingCount;
    const c4 = await fetch(`${baseUrl}/api/v1/webhooks/hostinger/mail-received`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${currentSecret}` },
      body: JSON.stringify({
        id: "dlv-case-4",
        event: "message.received",
        timestamp: new Date().toISOString(),
        data: {
          eventId: "evt-ooo-001",
          mailboxAddress: "test@staging.nexfab3d.com",
          messageId: "<ooo-001@company.de>",
          from: "Hans Mueller <hans@company.de>",
          subject: "Automatic reply: Out of office until Jan 5",
          plainBody: "I am currently out of the office with limited access to email. Will respond when I return."
        }
      })
    });
    assert.equal(c4.status, 200);
    const ev4 = await waitForEventDone(baseUrl, adminToken, ((await c4.json()) as { eventRecordId: string }).eventRecordId);
    assert.equal(ev4.mailType, "auto_reply");
    assert.equal(ev4.threadId, undefined);
    const pendingAfter4 = ((await (await fetch(`${baseUrl}/api/mail/pending-reply/count`, {
      headers: { Authorization: `Bearer ${adminToken}` }
    })).json()) as { pendingCount: number }).pendingCount;
    assert.equal(pendingAfter4, pendingBefore4);
    console.log("  [PASS] Case 4: Auto-reply -> mail_type=auto_reply & pendingCount unchanged");

    // === Case 5: Unsubscribe -> suppression(reason=unsubscribe) ===
    const c5 = await fetch(`${baseUrl}/api/v1/webhooks/hostinger/mail-received`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${currentSecret}` },
      body: JSON.stringify({
        id: "dlv-case-5",
        event: "message.received",
        timestamp: new Date().toISOString(),
        data: {
          eventId: "evt-unsub-001",
          mailboxAddress: "test@staging.nexfab3d.com",
          messageId: "<unsub-001@client.fr>",
          from: "Jean Dupont <jean@client.fr>",
          subject: "Re: 3D Filament Catalog",
          plainBody: "Please unsubscribe and remove me from your mailing list."
        }
      })
    });
    assert.equal(c5.status, 200);
    const ev5 = await waitForEventDone(baseUrl, adminToken, ((await c5.json()) as { eventRecordId: string }).eventRecordId);
    assert.equal(ev5.mailType, "unsubscribe");
    const supCheck5 = await (await fetch(`${baseUrl}/api/v1/suppression/check?email=jean@client.fr`, {
      headers: { Authorization: `Bearer ${adminToken}` }
    })).json() as { suppressed: boolean; entry: { reason: string } };
    assert.equal(supCheck5.suppressed, true);
    assert.equal(supCheck5.entry.reason, "unsubscribe");
    console.log("  [PASS] Case 5: Unsubscribe -> suppression reason=unsubscribe");

    // === Case 6: Duplicate delivery idempotency ===
    const c6 = await fetch(`${baseUrl}/api/v1/webhooks/hostinger/mail-received`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${currentSecret}` },
      body: JSON.stringify({
        id: "dlv-case-6-dup",
        event: "message.received",
        timestamp: new Date().toISOString(),
        data: {
          eventId: "evt-human-001",
          mailboxAddress: "test@staging.nexfab3d.com",
          messageId: "<human-001@buyer-eu.de>",
          from: "Klaus Weber <klaus@buyer-eu.de>",
          subject: "Re: PAHT-CF 1.75mm quotation request",
          plainBody: "Duplicate delivery"
        }
      })
    });
    assert.equal(c6.status, 200);
    const c6Json = (await c6.json()) as { ok: boolean; duplicate: boolean };
    assert.equal(c6Json.duplicate, true);
    console.log("  [PASS] Case 6: Duplicate eventId returns 200 duplicate=true");

    // === Case 7: Wrong Bearer -> 401 + audit log, no business table write ===
    const c7 = await fetch(`${baseUrl}/api/v1/webhooks/hostinger/mail-received`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer wrong_secret_xyz" },
      body: JSON.stringify({
        id: "dlv-case-7",
        event: "message.received",
        data: { eventId: "evt-unauth-1", mailboxAddress: "test@staging.nexfab3d.com" }
      })
    });
    assert.equal(c7.status, 401);
    const auditLogs = ((await (await fetch(`${baseUrl}/api/v1/webhooks/hostinger/audit-logs`, {
      headers: { Authorization: `Bearer ${adminToken}` }
    })).json()) as { logs: Array<{ action: string }> }).logs;
    assert.ok(auditLogs.some((l) => l.action === "auth_failed"));
    console.log("  [PASS] Case 7: Wrong Bearer -> 401 & recorded in security audit logs");

    // === Case 8: Forced async failure -> dead_letter -> replay succeeds ===
    setHostingerWebhookTestHooks({
      forceClassifyFailOnce: true,
      retryDelaysMs: [], // 0 retries => immediate dead_letter on failure
      feishuSyncHandler: async () => ({ ok: true })
    });
    const c8 = await fetch(`${baseUrl}/api/v1/webhooks/hostinger/mail-received`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${currentSecret}` },
      body: JSON.stringify({
        id: "dlv-case-8",
        event: "message.received",
        timestamp: new Date().toISOString(),
        data: {
          eventId: "evt-dlq-001",
          mailboxAddress: "test@staging.nexfab3d.com",
          messageId: "<dlq-001@buyer.uk>",
          from: "Sarah Lee <sarah@buyer.uk>",
          subject: "Sample order inquiry",
          plainBody: "Can you send 3 spools of PETG-CF to London?"
        }
      })
    });
    assert.equal(c8.status, 200);
    const ev8Id = ((await c8.json()) as { eventRecordId: string }).eventRecordId;
    const ev8Dead = await waitForEventDone(baseUrl, adminToken, ev8Id);
    assert.equal(ev8Dead.classifyStatus, "dead_letter");

    const replayResp = await fetch(`${baseUrl}/api/v1/webhooks/hostinger/events/${ev8Id}/replay`, {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    assert.equal(replayResp.status, 200);
    const replayJson = (await replayResp.json()) as { event: { classifyStatus: string; mailType: string } };
    assert.equal(replayJson.event.classifyStatus, "done");
    assert.equal(replayJson.event.mailType, "human");
    console.log("  [PASS] Case 8: Dead-letter captured & admin replay succeeded idempotently");

    // === Case 9: Paused webhook + polling reconcile backfill ===
    const recResp = await fetch(`${baseUrl}/api/v1/webhooks/hostinger/reconcile`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        inboxMessages: [
          {
            mailboxAddress: "test@staging.nexfab3d.com",
            messageId: "<missed-while-paused@buyer.it>",
            from: "Marco Rossi <marco@buyer.it>",
            subject: "Quote needed for ASA filament",
            plainBody: "Hi, please send MOQ and FOB price for ASA 1.75mm."
          }
        ]
      })
    });
    assert.equal(recResp.status, 200);
    const recJson = (await recResp.json()) as { backfilled: number; byMailbox: Array<{ diffAfterBackfill: number }> };
    assert.equal(recJson.backfilled, 1);
    assert.equal(recJson.byMailbox[0].diffAfterBackfill, 0);
    console.log("  [PASS] Case 9: Polling reconcile backfilled missed message & diff=0");

    // === Case 10: Secret rotation -> old 401, new 200 ===
    const rotResp = await fetch(`${baseUrl}/api/v1/webhooks/hostinger/mailboxes/${mailboxId}/rotate-secret`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({})
    });
    assert.equal(rotResp.status, 200);
    const rotJson = (await rotResp.json()) as { rotatedSecretOnce: string };
    const oldSecret = currentSecret;
    currentSecret = rotJson.rotatedSecretOnce;

    const oldTry = await fetch(`${baseUrl}/api/v1/webhooks/hostinger/mail-received`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${oldSecret}` },
      body: JSON.stringify({ id: "dlv-rot-old", event: "message.received", data: { mailboxAddress: "test@staging.nexfab3d.com" } })
    });
    assert.equal(oldTry.status, 401);

    const newTry = await fetch(`${baseUrl}/api/v1/webhooks/hostinger/mail-received`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${currentSecret}` },
      body: JSON.stringify({
        id: "dlv-rot-new",
        event: "message.received",
        data: { eventId: "", mailboxAddress: "test@staging.nexfab3d.com", from: "t@example.com", subject: "Test Webhook Delivery" }
      })
    });
    assert.equal(newTry.status, 200);
    console.log("  [PASS] Case 10: Secret rotation -> old 401, new 200");

    // === Case 11: 50-email classification benchmark (>=95% accuracy, 0% auto->human leak) ===
    const samples: Array<{ expected: MailType; from: string; subject: string; body: string; eventId?: string }> = [
      // 3 test
      { expected: "test", from: "no-reply@example.com", subject: "Test Webhook Delivery", body: "test", eventId: "" },
      { expected: "test", from: "ping@example.com", subject: "Ping", body: "ping", eventId: "" },
      { expected: "test", from: "webhook@hostinger.com", subject: "Test Webhook Delivery", body: "ok", eventId: "e1" },
      // 8 bounce
      { expected: "bounce", from: "MAILER-DAEMON@mail.hostinger.com", subject: "Undelivered Mail Returned to Sender", body: "550 5.1.1 User unknown\nFinal-Recipient: rfc822; a@b.com" },
      { expected: "bounce", from: "postmaster@mx.google.com", subject: "Delivery Status Notification (Failure)", body: "550-5.1.1 The email account does not exist" },
      { expected: "bounce", from: "mail-daemon@secureserver.net", subject: "Mail delivery failed: returning message", body: "554 permanent error" },
      { expected: "bounce", from: "postmaster@outlook.com", subject: "Undeliverable: Filament quote", body: "550 5.4.1 Recipient address rejected" },
      { expected: "bounce", from: "mailer-daemon@ionos.de", subject: "Failure Notice", body: "550 Requested action not taken: mailbox unavailable" },
      { expected: "bounce", from: "postmaster@ovh.net", subject: "Returned mail: see transcript", body: "Diagnostic-Code: smtp; 550 No such user" },
      { expected: "bounce", from: "delivery@mail.eu", subject: "Delivery failure", body: "552 5.2.2 Mailbox full" },
      { expected: "bounce", from: "postmaster@qq.com", subject: "退信通知：无法投递", body: "550 Mailbox not found" },
      // 4 deferred
      { expected: "deferred", from: "MAILER-DAEMON@mail.hostinger.com", subject: "Warning: message delayed 4 hours", body: "Delivery delayed, will be retried automatically." },
      { expected: "deferred", from: "postmaster@mx.de", subject: "Delivery delayed", body: "Message temporarily deferred, will be retried." },
      { expected: "deferred", from: "mail-daemon@relay.net", subject: "Deferred: Re: Quote", body: "Your message has been deferred and will be retried." },
      { expected: "deferred", from: "postmaster@mail.fr", subject: "投递延迟通知", body: "延迟投递，系统将自动重试" },
      // 5 unsubscribe
      { expected: "unsubscribe", from: "john@acme3d.com", subject: "Re: Filament supply", body: "Please unsubscribe me from your emails." },
      { expected: "unsubscribe", from: "anna@printshop.de", subject: "Unsubscribe", body: "Remove me from your list please." },
      { expected: "unsubscribe", from: "tom@studio.co.uk", subject: "Re: Sample box", body: "Stop emailing us, opt out immediately or I will report spam." },
      { expected: "unsubscribe", from: "li@maker.cn", subject: "退订", body: "请取消订阅，不要再发开发信了。" },
      { expected: "unsubscribe", from: "paul@fab.nl", subject: "Re: Offer", body: "Please take me off your mailing list." },
      // 3 verification
      { expected: "verification", from: "antispam@mailinblack.com", subject: "Verify your email", body: "Mailinblack anti-spam verification: click here to validate your message." },
      { expected: "verification", from: "guard@company.fr", subject: "Human verification required", body: "Please click the link below to confirm you are human." },
      { expected: "verification", from: "verify@filter.eu", subject: "Challenge-response check", body: "Anti-spam verification required to deliver your email." },
      // 7 auto_reply
      { expected: "auto_reply", from: "max@print.de", subject: "Automatische Antwort: Re: PLA", body: "Ich bin derzeit nicht im Büro." },
      { expected: "auto_reply", from: "claire@3dfab.fr", subject: "Réponse automatique: Filament", body: "Je suis absente du bureau." },
      { expected: "auto_reply", from: "bob@usa3d.com", subject: "Out of Office: Re: Quote", body: "I am currently out of the office on vacation and will respond when I return." },
      { expected: "auto_reply", from: "elena@print.es", subject: "Respuesta automática", body: "Gracias por su mensaje, estoy de vacaciones." },
      { expected: "auto_reply", from: "piotr@druk3d.pl", subject: "Automatic reply: Samples", body: "Dziękujemy za kontakt. Currently out of the office." },
      { expected: "auto_reply", from: "wang@factory.cn", subject: "自动回复：休假中", body: "您好，我目前正在休假，回来后尽快回复。" },
      { expected: "auto_reply", from: "mark@tech.uk", subject: "OOO until Monday", body: "Away from the office until Monday." },
      // 5 ticket_receipt
      { expected: "ticket_receipt", from: "support@3dstore.com", subject: "[Support] Ticket #88421 received", body: "We have received your request and created ticket #88421. Do not reply above this line." },
      { expected: "ticket_receipt", from: "helpdesk@printlab.de", subject: "Case #10293 opened", body: "Your support ticket has been created." },
      { expected: "ticket_receipt", from: "service@maker.eu", subject: "Request #4421 received", body: "We have received your message and will assign an agent." },
      { expected: "ticket_receipt", from: "cs@techshop.fr", subject: "Ticket ID: 5512", body: "Your support request has been received." },
      { expected: "ticket_receipt", from: "support@vendor.cn", subject: "工单已创建 #9012", body: "已收到您的工单，请勿在此行上方回复。" },
      // 5 marketing
      { expected: "marketing", from: "newsletter@3dprintingindustry.com", subject: "Weekly 3D Printing Digest", body: "View this email in your browser. Manage your email preferences." },
      { expected: "marketing", from: "noreply@alibaba.com", subject: "Special Offer this week", body: "You are receiving this email because you subscribed. Click here to unsubscribe." },
      { expected: "marketing", from: "marketing@exhibitions.eu", subject: "Formnext 2026 Exhibitor Newsletter", body: "Update subscription preferences or unsubscribe." },
      { expected: "marketing", from: "notifications@github.com", subject: "Security alert", body: "Manage your email preferences." },
      { expected: "marketing", from: "promo@logistics.com", subject: "Freight rates newsletter", body: "View this email in your browser. Special offer." },
      // 10 human
      { expected: "human", from: "dave@splinearc.com", subject: "Re: Filament samples for Spline Arc LLC", body: "Sure, share your catalog and FOB pricing for PAHT-CF and ASA." },
      { expected: "human", from: "lukas@3d-model-print.sk", subject: "Re: Sample box", body: "We confirm the free sample set: PLA white, PETG white and ABS black." },
      { expected: "human", from: "sofia@artin2001.it", subject: "Re: Reliable filament supply", body: "Can you send your TDS and MOQ for 1.75mm PETG-CF?" },
      { expected: "human", from: "james@3d3d.ca", subject: "Re: Filament samples", body: "What is your DDP price to Toronto for 200 spools of PLA+?" },
      { expected: "human", from: "martin@proprint.de", subject: "Inquiry: PA12-CF 2.85mm", body: "Do you produce 2.85mm PA12-CF? Need 500kg monthly." },
      { expected: "human", from: "henrik@nordicfab.se", subject: "Re: NexFab 3D Filament", body: "Thanks for reaching out, let's schedule a call next Tuesday." },
      { expected: "human", from: "carlos@impresion3d.es", subject: "Presupuesto PLA y TPU", body: "Hola, necesitamos precios FOB para 1000 bobinas de PLA y TPU 95A." },
      { expected: "human", from: "olivier@atelier3d.fr", subject: "Demande d'échantillons", body: "Bonjour, pouvez-vous envoyer des échantillons de PETG et ASA ?" },
      { expected: "human", from: "emily@protolab.co.uk", subject: "PI request for trial order", body: "Please issue a Proforma Invoice for 100 spools of PLA Matte Black." },
      { expected: "human", from: "kenji@tokyo3d.jp", subject: "Distributor inquiry", body: "We are interested in distributing your engineering filaments in Japan." }
    ];

    assert.equal(samples.length, 50);
    let correct = 0;
    let autoLeakedToHuman = 0;
    for (const s of samples) {
      const r = classifyInboundMail({
        fromEmail: s.from,
        subject: s.subject,
        bodyText: s.body,
        eventId: s.eventId ?? "evt-bench"
      });
      if (r.mailType === s.expected) correct++;
      if (s.expected !== "human" && r.mailType === "human") autoLeakedToHuman++;
    }
    const accuracy = (correct / samples.length) * 100;
    console.log(`  [PASS] Case 11: 50-mail benchmark accuracy=${accuracy.toFixed(1)}% (${correct}/50), autoLeakedToHuman=${autoLeakedToHuman}`);
    assert.ok(accuracy >= 95, `Expected >=95% accuracy, got ${accuracy}%`);
    assert.equal(autoLeakedToHuman, 0, "Auto-emails leaking into human/pending-reply MUST be 0");

    // Verify Health & Daily Report endpoints
    const health = (await (await fetch(`${baseUrl}/api/v1/webhooks/hostinger/health`, {
      headers: { Authorization: `Bearer ${adminToken}` }
    })).json()) as { ok: boolean; deadLetterCount: number; suppressionTotal: number };
    assert.equal(health.ok, true);
    assert.equal(health.deadLetterCount, 0);
    assert.ok(health.suppressionTotal >= 2);

    const daily = (await (await fetch(`${baseUrl}/api/v1/webhooks/hostinger/daily-report`, {
      headers: { Authorization: `Bearer ${adminToken}` }
    })).json()) as { ok: boolean; totalEvents: number };
    assert.equal(daily.ok, true);
    assert.ok(daily.totalEvents >= 6);

    console.log("\nALL 12 STAGING ACCEPTANCE CASES + 50-MAIL BENCHMARK PASSED!");
  } finally {
    server.close();
  }
  process.exit(0);
}

run().catch((err) => {
  console.error("TEST FAILED:", err);
  process.exit(1);
});

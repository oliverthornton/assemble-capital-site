import { formatAttribution } from "./lead-guard.mjs";

// Lead notification emails via Resend's HTTP API (no SDK). Configure in Vercel:
//   RESEND_API_KEY    – Resend API key
//   LEAD_NOTIFY_TO    – recipients, comma-separated
//   LEAD_NOTIFY_FROM  – verified sender, e.g.
//                       Assemble Capital <notifications@send.assemble.capital>
//
// All three are required. If any is missing the send is skipped and the caller
// must not tell the visitor the lead was received.
// Each recipient is a separate Resend call. One rejected address cannot drop the others.
// Reply-To is the submitter's email.

const esc = (v) =>
  String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

export function splitRecipients(value) {
  const parts = typeof value === "string" ? value.split(",") : Array.isArray(value) ? value : [];
  const out = [];
  const seen = new Set();
  for (const part of parts) {
    if (typeof part !== "string") continue;
    const addr = part.trim();
    const key = addr.toLowerCase();
    if (!addr || seen.has(key)) continue;
    seen.add(key);
    out.push(addr);
  }
  return out;
}

export function missingEmailEnv() {
  const missing = [];
  if (!process.env.RESEND_API_KEY?.trim()) missing.push("RESEND_API_KEY");
  if (!splitRecipients(process.env.LEAD_NOTIFY_TO).length) missing.push("LEAD_NOTIFY_TO");
  if (!process.env.LEAD_NOTIFY_FROM?.trim()) missing.push("LEAD_NOTIFY_FROM");
  return missing;
}

export function emailConfigured() {
  return missingEmailEnv().length === 0;
}

export function senderFrom() {
  return process.env.LEAD_NOTIFY_FROM?.trim() || "";
}

function subjectFor(lead) {
  const name = lead.name.replace(/[\r\n]+/g, " ");
  const where = lead.context === "submit-a-deal" && lead.address ? lead.address : lead.interest || "Inquiry";
  return `New lead: ${name} · ${where}`.replace(/[\r\n]+/g, " ").slice(0, 180);
}

export async function emailLead(lead, attachments = []) {
  const key = process.env.RESEND_API_KEY?.trim();
  const to = splitRecipients(process.env.LEAD_NOTIFY_TO);
  const from = senderFrom();
  if (!key || !to.length || !from) {
    return { ok: false, partial: false, skipped: true, delivered: [], failed: [] };
  }

  const rows = [
    ["Name", lead.name],
    ["Email", lead.email],
    ["Phone", lead.phone],
    ["Address", lead.address],
    ...Object.entries(lead.details ?? {}),
    ["Message", lead.message],
    ["Form", lead.context],
    ["Page", lead.page],
    ["First-touch attribution", formatAttribution(lead.attribution?.first_touch)],
    ["Session attribution", formatAttribution(lead.attribution?.session)],
    ["Received", lead.receivedAt],
  ];
  const html = `<div style="font-family:Helvetica,Arial,sans-serif;color:#140f0f;max-width:640px">
<p style="letter-spacing:.2em;text-transform:uppercase;font-size:11px;color:#8f7351;margin:0 0 8px">Assemble Capital website</p>
<h2 style="margin:0 0 20px;font-weight:600">${esc(lead.name)} · ${esc(lead.interest || "Inquiry")}</h2>
<table style="border-collapse:collapse;width:100%;font-size:14px">${rows
    .filter(([, v]) => v != null && v !== "")
    .map(([k, v]) => `<tr><td style="padding:8px 12px 8px 0;color:#5c534c;vertical-align:top;white-space:nowrap">${esc(k)}</td><td style="padding:8px 0;border-bottom:1px solid #eee;white-space:pre-wrap">${esc(v)}</td></tr>`)
    .join("")}</table>
<p style="font-size:12px;color:#5c534c;margin-top:24px">Reply to this email to respond to ${esc(lead.name)} directly.</p></div>`;

  const subject = subjectFor(lead);
  const settled = await Promise.allSettled(
    to.map(async (rcpt) => {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          from,
          to: [rcpt],
          reply_to: lead.email,
          subject,
          html,
          ...(attachments.length ? { attachments } : {}),
        }),
      });
      if (!res.ok) {
        const detail = (await res.text()).slice(0, 300);
        return { rcpt, ok: false, status: res.status, detail };
      }
      return { rcpt, ok: true, status: res.status, detail: "" };
    }),
  );

  const delivered = [];
  const failed = [];
  settled.forEach((item, i) => {
    const rcpt = to[i] ?? "unknown";
    if (item.status === "rejected") {
      const reason = item.reason instanceof Error ? item.reason.message : String(item.reason);
      failed.push({ to: rcpt, status: 0, detail: reason.slice(0, 300) });
      return;
    }
    if (item.value.ok) delivered.push(item.value.rcpt);
    else failed.push({ to: item.value.rcpt, status: item.value.status, detail: item.value.detail });
  });

  const form = String(lead.context ?? "");
  const rejected = failed.map((f) => `${f.to}:${f.status}${f.detail ? ` ${f.detail.replace(/\s+/g, " ").slice(0, 160)}` : ""}`).join(" | ");
  if (delivered.length > 0 && failed.length > 0) {
    console.error(`[lead] PARTIAL DELIVERY form=${form} delivered=${delivered.join(",")} rejected=${rejected}`);
  } else if (failed.length > 0) {
    console.error(`[lead] EMAIL DELIVERY FAILED form=${form} rejected=${rejected}`);
  }

  return {
    ok: delivered.length > 0,
    partial: delivered.length > 0 && failed.length > 0,
    skipped: false,
    delivered,
    failed,
  };
}

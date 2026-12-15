import { emailConfigured, emailLead, missingEmailEnv } from "./lead-email.mjs";
import {
  claimSubmission,
  clientIp,
  dedupeKey,
  isHoneypot,
  isValidEmail,
  releaseSubmission,
  shapeLead,
  takeFiles,
  takeRateLimit,
  validateLead,
  withFileDetails,
} from "./lead-guard.mjs";
import { turnstileSiteKey, verifyTurnstile } from "./turnstile.mjs";

// Every lead is emailed through Resend. Nothing else is stored or forwarded.
// If the email env vars are missing, fail loudly and do not report success.

function logLead(prefix, lead) {
  console.error(prefix, JSON.stringify(lead));
}

export function publicLeadConfig() {
  return { turnstileSiteKey: turnstileSiteKey() };
}

export async function handleLead(req) {
  const ip = clientIp(req);
  const limit = takeRateLimit(ip);
  if (!limit.ok) {
    console.warn("[lead] rate limited");
    return Response.json({ error: "rate_limit" }, { status: 429, headers: { "retry-after": String(limit.retryAfter) } });
  }

  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) return Response.json({ error: "invalid" }, { status: 400 });
  const data = body;

  // Honeypot: look like success so a bot stops. The page must not count a conversion.
  // The field is `website`. `company` is a real brokerage field on the deal form.
  if (isHoneypot(data)) return Response.json({ ok: true, ignored: true });

  if (!isValidEmail(data.email)) {
    console.warn("[lead] rejected invalid email");
    return Response.json({ error: "invalid" }, { status: 400 });
  }
  if (validateLead(data)) return Response.json({ error: "invalid" }, { status: 400 });

  const files = takeFiles(data.files);
  const lead = withFileDetails(shapeLead(data, new Date().toISOString()), files);
  const duplicateKey = dedupeKey(lead);
  if (claimSubmission(duplicateKey) === "duplicate") {
    console.log(`[lead] duplicate suppressed form=${lead.context ?? ""}`);
    return Response.json({ ok: true, ignored: true, duplicate: true });
  }

  const token = data.turnstileToken ?? data["cf-turnstile-response"];
  const turnstile = await verifyTurnstile(token, ip === "unknown" ? undefined : ip);
  if (!turnstile.ok) {
    releaseSubmission(duplicateKey);
    console.warn(`[lead] turnstile rejected reason=${turnstile.reason}`);
    return Response.json({ error: "verification" }, { status: 403 });
  }

  if (!emailConfigured()) {
    releaseSubmission(duplicateKey);
    const missing = missingEmailEnv().join(",");
    console.error(`[lead] NOT CONFIGURED missing=${missing} — lead was not emailed`);
    logLead("[lead] DELIVERY FAILED (email not configured)", lead);
    return Response.json({ error: "delivery" }, { status: 503 });
  }

  const delivery = await emailLead(lead, files.attachments);
  console.log(`[lead] channels email=${delivery.skipped ? "off" : delivery.partial ? "partial" : delivery.ok ? "ok" : "fail"} form=${lead.context ?? ""}`);
  if (!delivery.ok) {
    releaseSubmission(duplicateKey);
    logLead("[lead] DELIVERY FAILED", lead);
    return Response.json({ error: "delivery" }, { status: 502 });
  }
  return Response.json({ ok: true, ...(delivery.partial ? { partial: true } : {}) });
}

export async function handleLeadHttp(req) {
  if (req.method === "GET") return Response.json(publicLeadConfig());
  if (req.method !== "POST") {
    return Response.json({ error: "method" }, { status: 405, headers: { Allow: "GET, POST" } });
  }
  return handleLead(req);
}

// Request guards for /api/lead: email format, field caps, per-IP rate limit, short-window dedupe.
// The rate limit and dedupe maps live on globalThis so a warm Vercel serverless isolate (including
// Fluid Compute, where one instance serves many requests) keeps them across invocations. They are
// not shared across isolates. No extra datastore is required.

const EMAIL_RE = /^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$/i;

export const FIELD_LIMITS = {
  name: 200,
  email: 254,
  phone: 40,
  address: 300,
  message: 4000,
  context: 80,
  page: 500,
  interest: 200,
  detailEntries: 20,
  detailKey: 80,
  detailValue: 500,
  attribution: 200,
  attributionUrl: 500,
};

const ATTRIBUTION_KEYS = [
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_term",
  "utm_content",
  "gclid",
  "fbclid",
];

/** 8 submissions per 10 minutes per IP on this isolate. */
export const LEAD_RATE_MAX = 8;
export const LEAD_RATE_WINDOW_MS = 10 * 60 * 1000;
/** Identical submissions inside this window are not emailed again. */
export const LEAD_DEDUPE_WINDOW_MS = 60 * 1000;

const CONTEXTS = new Set(["investor-network", "submit-a-deal"]);
const MAX_FILES = 10;
const MAX_ATTACHMENT_BYTES = 2_500_000;

export function resetLeadGuardsForTests() {
  const g = globalThis;
  g.__acLeadGuard = { hits: new Map(), seen: new Map() };
}

function guardState() {
  const g = globalThis;
  if (!g.__acLeadGuard) g.__acLeadGuard = { hits: new Map(), seen: new Map() };
  return g.__acLeadGuard;
}

/** Reject strings Resend will not accept, before any delivery attempt. */
export function isValidEmail(value) {
  if (typeof value !== "string") return false;
  const email = value.trim();
  if (email.length < 6 || email.length > FIELD_LIMITS.email) return false;
  return EMAIL_RE.test(email);
}

export function capString(value, max) {
  if (value == null || value === "") return undefined;
  const s = String(value).replace(/[\u0000]/g, "").trim().slice(0, max);
  return s === "" ? undefined : s;
}

function oneLine(value, max) {
  const s = capString(value, max);
  return s ? s.replace(/[\r\n]+/g, " ") : undefined;
}

/** First address Vercel sets. x-real-ip is a single client IP; x-forwarded-for is the fallback. */
export function clientIp(req) {
  const real = req.headers.get("x-real-ip")?.trim();
  if (real) return real.slice(0, 80);
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first.slice(0, 80);
  }
  return "unknown";
}

export function takeRateLimit(ip, now = Date.now()) {
  const buckets = guardState().hits;
  const id = ip || "unknown";
  const prev = (buckets.get(id) ?? []).filter((t) => now - t < LEAD_RATE_WINDOW_MS);
  if (buckets.size > 2000) {
    for (const [key, times] of buckets) {
      const fresh = times.filter((t) => now - t < LEAD_RATE_WINDOW_MS);
      if (fresh.length === 0) buckets.delete(key);
      else buckets.set(key, fresh);
    }
  }
  if (prev.length >= LEAD_RATE_MAX) {
    buckets.set(id, prev);
    const retryAfter = Math.max(1, Math.ceil((prev[0] + LEAD_RATE_WINDOW_MS - now) / 1000));
    return { ok: false, retryAfter };
  }
  prev.push(now);
  buckets.set(id, prev);
  return { ok: true };
}

export function claimSubmission(key, now = Date.now()) {
  const seen = guardState().seen;
  if (seen.size > 5000) {
    for (const [k, exp] of seen) {
      if (exp <= now) seen.delete(k);
    }
  }
  const exp = seen.get(key);
  if (exp && exp > now) return "duplicate";
  seen.set(key, now + LEAD_DEDUPE_WINDOW_MS);
  return "new";
}

export function releaseSubmission(key) {
  guardState().seen.delete(key);
}

export function dedupeKey(lead) {
  return JSON.stringify([
    lead.email.toLowerCase(),
    lead.name.trim().toLowerCase(),
    lead.phone ?? "",
    lead.address ?? "",
    lead.interest ?? "",
    lead.context ?? "",
    lead.page ?? "",
    lead.message ?? "",
    lead.details ?? {},
  ]);
}

function honeypotFilled(body) {
  const website = typeof body.website === "string" ? body.website.trim() : "";
  return website.length > 0;
}

export function isHoneypot(body) {
  return honeypotFilled(body);
}

function consentGiven(value) {
  return value === true || value === "yes" || value === "on";
}

/** Returns an error code, or "" when the existing required fields are present. */
export function validateLead(body) {
  const context = typeof body.context === "string" ? body.context : "";
  if (!CONTEXTS.has(context)) return "invalid";
  if (!isValidEmail(body.email)) return "invalid";
  if (!capString(body.phone, FIELD_LIMITS.phone)) return "invalid";
  if (context === "investor-network") {
    const first = capString(body.first, 100);
    const last = capString(body.last, 100);
    const name = capString(body.name, FIELD_LIMITS.name);
    if (!name && !(first && last)) return "invalid";
    if (!capString(body.accredited, 40)) return "invalid";
    return "";
  }
  if (!capString(body.name, FIELD_LIMITS.name)) return "invalid";
  if (!capString(body.role, 80)) return "invalid";
  if (!capString(body.address, FIELD_LIMITS.address)) return "invalid";
  if (!consentGiven(body.consent)) return "invalid";
  return "";
}

function putDetail(details, label, value, max = FIELD_LIMITS.detailValue) {
  if (Object.keys(details).length >= FIELD_LIMITS.detailEntries) return;
  const text = Array.isArray(value) ? value.map((part) => String(part)).join(", ") : value;
  const s = capString(text, max);
  if (!s) return;
  const key = label.slice(0, FIELD_LIMITS.detailKey);
  if (!key || details[key] != null) return;
  details[key] = s;
}

function shapeTouch(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const touch = {};
  for (const key of ATTRIBUTION_KEYS) {
    const value = oneLine(raw[key], FIELD_LIMITS.attribution);
    if (value) touch[key] = value;
  }
  const landing = oneLine(raw.landing_page, FIELD_LIMITS.attributionUrl);
  const referrer = oneLine(raw.referrer, FIELD_LIMITS.attributionUrl);
  if (landing) touch.landing_page = landing;
  if (referrer) touch.referrer = referrer;
  return Object.keys(touch).length ? touch : undefined;
}

/** Optional first-touch / session campaign fields. Unknown keys are dropped. */
export function shapeAttribution(body) {
  const nested = body && typeof body.attribution === "object" && body.attribution && !Array.isArray(body.attribution)
    ? body.attribution
    : null;
  const first = shapeTouch(nested ? (nested.first_touch ?? nested.first) : body);
  const session = shapeTouch(nested ? nested.session : body);
  if (!first && !session) return undefined;
  return {
    ...(first ? { first_touch: first } : {}),
    ...(session ? { session } : {}),
  };
}

export function formatAttribution(touch) {
  if (!touch) return undefined;
  const parts = [];
  for (const key of ATTRIBUTION_KEYS) {
    if (touch[key]) parts.push(`${key}=${touch[key]}`);
  }
  if (touch.landing_page) parts.push(`landing_page=${touch.landing_page}`);
  if (touch.referrer) parts.push(`referrer=${touch.referrer}`);
  return parts.length ? parts.join("; ") : undefined;
}

export function shapeLead(body, receivedAt) {
  const context = capString(body.context, FIELD_LIMITS.context) || "";
  const email = String(body.email ?? "").trim().slice(0, FIELD_LIMITS.email);
  const first = capString(body.first, 100) || "";
  const last = capString(body.last, 100) || "";
  const combined = [first, last].filter(Boolean).join(" ");
  const name = (capString(body.name, FIELD_LIMITS.name) || combined).slice(0, FIELD_LIMITS.name);
  const details = {};
  if (context === "investor-network") {
    putDetail(details, "Accredited investor", body.accredited, 40);
    putDetail(details, "Strategies of interest", body.interest, FIELD_LIMITS.interest);
    putDetail(details, "Typical investment size", body.range, 80);
    putDetail(details, "Private real estate experience", body.experience, 80);
    putDetail(details, "How they heard about us", body.heard, 120);
    putDetail(details, "Referred by", body.referred, 200);
  } else if (context === "submit-a-deal") {
    putDetail(details, "Role", body.role, 80);
    putDetail(details, "Company", body.company, 200);
    putDetail(details, "Asking price", body.asking_price, 80);
    putDetail(details, "Lot size (SF)", body.lot_size, 40);
    putDetail(details, "Zoning", body.zoning, 80);
    putDetail(details, "Property type", body.property_type, 80);
    putDetail(details, "Occupancy", body.occupancy, 80);
    putDetail(details, "Status", body.deal_status, 80);
  }
  const messageSource = context === "submit-a-deal" ? body.notes : body.message;
  return {
    source: "assemble.capital",
    name,
    email,
    phone: capString(body.phone, FIELD_LIMITS.phone),
    address: oneLine(body.address, FIELD_LIMITS.address),
    message: capString(messageSource, FIELD_LIMITS.message),
    interest: context === "submit-a-deal" ? "Deal submission" : "Investor network",
    context,
    page: oneLine(body.page, FIELD_LIMITS.page),
    details: Object.keys(details).length ? details : undefined,
    attribution: shapeAttribution(body),
    receivedAt,
  };
}

function looksLikeBase64(value) {
  return value.length >= 8 && value.length <= 4_000_000 && /^[A-Za-z0-9+/]+={0,2}$/.test(value);
}

/** Pull optional deal-file names and small attachments. Bytes never go into the logged lead. */
export function takeFiles(value) {
  const names = [];
  const attachments = [];
  if (!Array.isArray(value)) return { names, attachments, omitted: false };
  let bytes = 0;
  let omitted = value.length > MAX_FILES;
  for (const item of value.slice(0, MAX_FILES)) {
    if (!item || typeof item !== "object") continue;
    const name = String(item.name || "file").replace(/[^\w.\- ()]+/g, "_").replace(/[\r\n]/g, "").slice(-80) || "file";
    names.push(name);
    const raw = typeof item.content === "string" ? item.content.replace(/\s/g, "") : "";
    if (!raw || !looksLikeBase64(raw)) {
      if (item.content) omitted = true;
      continue;
    }
    const size = Math.floor((raw.length * 3) / 4);
    if (bytes + size > MAX_ATTACHMENT_BYTES) {
      omitted = true;
      continue;
    }
    bytes += size;
    attachments.push({ filename: name, content: raw });
  }
  return { names, attachments, omitted };
}

export function withFileDetails(lead, files) {
  if (!files.names.length) return lead;
  const details = { ...(lead.details || {}) };
  putDetail(details, "Files", files.names.join(", "));
  if (!files.attachments.length) putDetail(details, "Files note", "Selected files were not included");
  else if (files.omitted) putDetail(details, "Files note", "Some files were too large to include");
  return { ...lead, details };
}

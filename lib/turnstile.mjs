// Cloudflare Turnstile siteverify. Off unless both the public site key and the secret are set,
// so the forms keep working before those env vars exist in Vercel.
//
//   NEXT_PUBLIC_TURNSTILE_SITE_KEY  widget site key (client)
//   TURNSTILE_SECRET_KEY            siteverify secret (server only)
//   TURNSTILE_HOSTNAMES             optional comma-separated hostnames siteverify must return.
//                                   When unset, a successful token is accepted without an extra
//                                   hostname allowlist.

export const TURNSTILE_ACTION = "lead";

const SITEVERIFY = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

let halfConfigWarned = false;
let hostnameWarned = false;

export function turnstileConfigured() {
  const secret = Boolean(process.env.TURNSTILE_SECRET_KEY?.trim());
  const site = Boolean(process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY?.trim());
  if (secret !== site && !halfConfigWarned) {
    halfConfigWarned = true;
    console.error("[lead] Turnstile is half-configured. Set both NEXT_PUBLIC_TURNSTILE_SITE_KEY and TURNSTILE_SECRET_KEY. Verification stays off until both are set.");
  }
  return secret && site;
}

export function resetTurnstileWarningsForTests() {
  halfConfigWarned = false;
  hostnameWarned = false;
}

export function turnstileHostnames() {
  return new Set(
    (process.env.TURNSTILE_HOSTNAMES ?? "")
      .split(",")
      .map((h) => h.trim().toLowerCase())
      .filter(Boolean),
  );
}

export function turnstileSiteKey() {
  return process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY?.trim() || "";
}

export async function verifyTurnstile(token, remoteip) {
  if (!turnstileConfigured()) return { ok: true };
  const secret = process.env.TURNSTILE_SECRET_KEY?.trim() ?? "";
  if (typeof token !== "string" || token.length === 0 || token.length > 2048) return { ok: false, reason: "missing" };

  const hostnames = turnstileHostnames();
  if (hostnames.size === 0 && !hostnameWarned) {
    hostnameWarned = true;
    console.warn("[lead] TURNSTILE_HOSTNAMES is unset; a successful Turnstile token is accepted for any hostname.");
  }

  let result;
  try {
    const res = await fetch(SITEVERIFY, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      signal: AbortSignal.timeout(10_000),
      body: new URLSearchParams({
        secret,
        response: token,
        ...(remoteip ? { remoteip } : {}),
      }),
    });
    if (!res.ok) return { ok: false, reason: `siteverify_${res.status}` };
    const body = await res.json();
    if (!body || typeof body !== "object") return { ok: false, reason: "siteverify_body" };
    result = body;
  } catch {
    return { ok: false, reason: "siteverify_error" };
  }

  if (result.success !== true) return { ok: false, reason: "rejected" };
  if (result.action !== TURNSTILE_ACTION) return { ok: false, reason: "action" };
  if (hostnames.size > 0 && !hostnames.has(String(result.hostname ?? "").toLowerCase())) {
    return { ok: false, reason: "hostname" };
  }
  return { ok: true };
}

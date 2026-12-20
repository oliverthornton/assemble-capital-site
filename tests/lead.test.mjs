// Demonstrates /api/lead: valid submit, bad email 400, dedupe, per-IP rate limit,
// Turnstile-off (and half-configured) path, missing env is not a success, per-recipient
// sends, and the client double-submit guard. No network. Run with:
//   node --test tests/lead.test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import test, { beforeEach } from "node:test";

import handler from "../api/lead.mjs";
import { emailLead, senderFrom, splitRecipients } from "../lib/lead-email.mjs";
import { handleLead, handleLeadHttp } from "../lib/lead-handler.mjs";
import {
  FIELD_LIMITS,
  LEAD_RATE_MAX,
  isValidEmail,
  resetLeadGuardsForTests,
  shapeLead,
  shapeAttribution,
  takeRateLimit,
} from "../lib/lead-guard.mjs";
import { acquireSubmitLock, releaseSubmitLock } from "../lib/submit-lock.mjs";
import { resetTurnstileWarningsForTests, verifyTurnstile } from "../lib/turnstile.mjs";

const ENV_KEYS = [
  "RESEND_API_KEY",
  "LEAD_NOTIFY_TO",
  "LEAD_NOTIFY_FROM",
  "NEXT_PUBLIC_TURNSTILE_SITE_KEY",
  "TURNSTILE_SECRET_KEY",
  "TURNSTILE_HOSTNAMES",
];

const saved = Object.fromEntries(ENV_KEYS.map((key) => [key, process.env[key]]));

function clearEnv() {
  for (const key of ENV_KEYS) delete process.env[key];
}

function restoreEnv() {
  for (const key of ENV_KEYS) {
    if (saved[key] === undefined) delete process.env[key];
    else process.env[key] = saved[key];
  }
}

beforeEach(() => {
  clearEnv();
  resetLeadGuardsForTests();
  resetTurnstileWarningsForTests();
  globalThis.fetch = async () => {
    throw new Error("unexpected network");
  };
});

test.after(() => {
  restoreEnv();
});

function leadRequest(body, ip = "203.0.113.10") {
  return new Request("https://assemble.capital/api/lead", {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": ip },
    body: JSON.stringify(body),
  });
}

const investor = (extra = {}) => ({
  context: "investor-network",
  first: "Ada",
  last: "Lovelace",
  email: "ada@example.com",
  phone: "3105550100",
  accredited: "Yes",
  interest: "SB 684 / SB 1123",
  range: "$100,000 – $250,000",
  ...extra,
});

function resendOk() {
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), body: JSON.parse(init.body) });
    return new Response("{}", { status: 200 });
  };
  return calls;
}

function configureEmail() {
  process.env.RESEND_API_KEY = "re_test";
  process.env.LEAD_NOTIFY_TO = "oliver@example.com, erik@example.com";
  process.env.LEAD_NOTIFY_FROM = "Assemble Capital <notifications@send.assemble.capital>";
}

test("invalid email is a 400 and never calls Resend", async () => {
  configureEmail();
  const calls = resendOk();
  const res = await handleLead(leadRequest(investor({ email: "not-an-email" })));
  assert.equal(res.status, 400);
  assert.equal((await res.json()).error, "invalid");
  assert.equal(calls.length, 0);
  assert.equal(isValidEmail("not-an-email"), false);
  assert.equal(isValidEmail("ada@example.com"), true);
});

test("attribution fields are optional and appear in the notification email", async () => {
  configureEmail();
  const calls = resendOk();
  const shaped = shapeLead(
    investor({
      attribution: {
        first_touch: {
          utm_source: "google",
          utm_medium: "cpc",
          gclid: "Cj0TEST",
          landing_page: "/?utm_source=google",
          referrer: "https://www.google.com/",
          email: "should-not-copy@example.com",
        },
        session: {
          utm_source: "facebook",
          fbclid: "IwARTEST",
          landing_page: "/contact.html?fbclid=IwARTEST",
        },
      },
    }),
    "2026-12-20T00:00:00.000Z",
  );
  assert.equal(shaped.attribution.first_touch.utm_source, "google");
  assert.equal(shaped.attribution.first_touch.email, undefined);
  assert.equal(shaped.attribution.session.fbclid, "IwARTEST");
  assert.equal(shapeAttribution({ email: "ada@example.com" }), undefined);

  const res = await handleLead(leadRequest(investor({
    email: "ada-attr@example.com",
    attribution: shaped.attribution,
  }), "203.0.113.41"));
  assert.equal(res.status, 200);
  assert.match(calls[0].body.html, /First-touch attribution/);
  assert.match(calls[0].body.html, /utm_source=google/);
  assert.match(calls[0].body.html, /Session attribution/);
  assert.match(calls[0].body.html, /fbclid=IwARTEST/);
  assert.equal(calls[0].body.html.includes("should-not-copy@example.com"), false);
});

test("a valid investor submit emails each recipient with Reply-To", async () => {
  configureEmail();
  const calls = resendOk();
  const res = await handleLead(leadRequest(investor()));
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true });
  assert.equal(calls.length, 2);
  assert.deepEqual(calls.map((call) => call.body.to), [["oliver@example.com"], ["erik@example.com"]]);
  for (const call of calls) {
    assert.equal(call.url, "https://api.resend.com/emails");
    assert.equal(call.body.from, "Assemble Capital <notifications@send.assemble.capital>");
    assert.equal(call.body.reply_to, "ada@example.com");
    assert.match(call.body.html, /Accredited investor/);
    assert.match(call.body.html, /\$100,000/);
    assert.equal(call.body.html.includes("re_test"), false);
  }
});

test("missing email env fails loudly and is not a success", async () => {
  process.env.RESEND_API_KEY = "re_test";
  const errors = [];
  const original = console.error;
  console.error = (...args) => errors.push(args.join(" "));
  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    return new Response("{}", { status: 200 });
  };
  try {
    const res = await handleLead(leadRequest(investor({ email: "ada-missing@example.com" })));
    assert.equal(res.status, 503);
    assert.deepEqual(await res.json(), { error: "delivery" });
    assert.equal(calls, 0);
    const logged = errors.join("\n");
    assert.match(logged, /NOT CONFIGURED missing=LEAD_NOTIFY_TO,LEAD_NOTIFY_FROM/);
    assert.match(logged, /DELIVERY FAILED \(email not configured\)/);
    assert.match(logged, /ada-missing@example.com/);
    assert.equal(logged.includes("re_test"), false);
  } finally {
    console.error = original;
  }
});

test("context, page, interest and message are length-capped", () => {
  const lead = shapeLead(
    investor({
      first: "N".repeat(500),
      last: "L".repeat(500),
      context: "investor-network",
      page: "p".repeat(1000),
      interest: "i".repeat(1000),
      message: "m".repeat(5000),
      accredited: "Yes".repeat(100),
    }),
    "2026-12-15T00:00:00.000Z",
  );
  assert.equal(lead.name.length, FIELD_LIMITS.name);
  assert.equal(lead.page.length, FIELD_LIMITS.page);
  assert.equal(lead.details["Strategies of interest"].length, FIELD_LIMITS.interest);
  assert.equal(lead.message.length, FIELD_LIMITS.message);
  assert.ok(lead.details["Accredited investor"].length <= 40);
});

test("rate limit is per IP and returns 429", async () => {
  configureEmail();
  resendOk();
  const ip = "198.51.100.8";
  for (let i = 0; i < LEAD_RATE_MAX; i++) {
    const res = await handleLead(leadRequest(investor({ email: `ada${i}@example.com` }), ip));
    assert.equal(res.status, 200, `request ${i}`);
  }
  const blocked = await handleLead(leadRequest(investor({ email: "ada-extra@example.com" }), ip));
  assert.equal(blocked.status, 429);
  assert.equal((await blocked.json()).error, "rate_limit");
  assert.ok(Number(blocked.headers.get("retry-after")) > 0);
  const other = await handleLead(leadRequest(investor({ email: "ada-other@example.com" }), "198.51.100.9"));
  assert.equal(other.status, 200);
});

test("a direct rate-limit unit honors the window", () => {
  const now = 1_000_000;
  for (let i = 0; i < LEAD_RATE_MAX; i++) assert.equal(takeRateLimit("203.0.113.4", now).ok, true);
  assert.equal(takeRateLimit("203.0.113.4", now).ok, false);
});

test("two identical parallel submits deliver once", async () => {
  configureEmail();
  const calls = resendOk();
  const body = investor({ message: "hello" });
  const [a, b] = await Promise.all([
    handleLead(leadRequest(body, "203.0.113.50")),
    handleLead(leadRequest(body, "203.0.113.50")),
  ]);
  const statuses = [a.status, b.status].sort();
  assert.deepEqual(statuses, [200, 200]);
  const payloads = await Promise.all([a.json(), b.json()]);
  assert.equal(payloads.filter((p) => p.duplicate).length, 1);
  assert.equal(payloads.filter((p) => p.ok && !p.duplicate).length, 1);
  assert.equal(calls.length, 2, "one submit, two recipients");
});

test("one rejected recipient does not drop the others", async () => {
  process.env.RESEND_API_KEY = "re_test";
  process.env.LEAD_NOTIFY_TO = "bad@example.com, ok@example.com, reject@example.com";
  process.env.LEAD_NOTIFY_FROM = "Assemble Capital <notifications@send.assemble.capital>";
  const bodies = [];
  globalThis.fetch = async (_url, init) => {
    const body = JSON.parse(init.body);
    bodies.push(body);
    if (body.to[0] === "bad@example.com") throw new Error("socket hang up");
    if (body.to[0] === "reject@example.com") return new Response("invalid recipient", { status: 422 });
    return new Response("{}", { status: 200 });
  };
  const errors = [];
  const original = console.error;
  console.error = (...args) => errors.push(args.join(" "));
  try {
    const result = await emailLead({
      name: "Ada Lovelace",
      email: "ada@example.com",
      context: "investor-network",
      interest: "Investor network",
    });
    assert.equal(result.ok, true);
    assert.equal(result.partial, true);
    assert.deepEqual(result.delivered, ["ok@example.com"]);
    assert.equal(result.failed.length, 2);
    assert.deepEqual(bodies.map((b) => b.to), [["bad@example.com"], ["ok@example.com"], ["reject@example.com"]]);
    for (const body of bodies) assert.equal(body.reply_to, "ada@example.com");
    assert.match(errors.join("\n"), /PARTIAL DELIVERY/);
    assert.match(errors.join("\n"), /bad@example.com:0/);
    assert.match(errors.join("\n"), /reject@example.com:422/);
  } finally {
    console.error = original;
  }
});

test("From is LEAD_NOTIFY_FROM and is required", () => {
  assert.equal(senderFrom(), "");
  process.env.LEAD_NOTIFY_FROM = "Assemble Capital <notifications@send.assemble.capital>";
  assert.equal(senderFrom(), "Assemble Capital <notifications@send.assemble.capital>");
  assert.deepEqual(splitRecipients(" a@example.com, A@example.com, b@example.com "), ["a@example.com", "b@example.com"]);
});

test("Turnstile stays off until both keys are set, then siteverify is required", async () => {
  assert.deepEqual(await verifyTurnstile(undefined), { ok: true });
  process.env.TURNSTILE_SECRET_KEY = "secret";
  assert.deepEqual(await verifyTurnstile(undefined), { ok: true });

  configureEmail();
  const calls = resendOk();
  const off = await handleLead(leadRequest(investor({ email: "ada-off@example.com" }), "203.0.113.70"));
  assert.equal(off.status, 200);
  assert.equal(calls.some((call) => String(call.url).includes("siteverify")), false);

  process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = "sitekey";
  process.env.TURNSTILE_HOSTNAMES = "assemble.capital,www.assemble.capital";
  const missing = await verifyTurnstile("");
  assert.equal(missing.ok, false);

  const rejected = await handleLead(leadRequest(investor({ email: "ada-turn@example.com", turnstileToken: "" }), "203.0.113.77"));
  assert.equal(rejected.status, 403);

  globalThis.fetch = async (url, init) => {
    const u = String(url);
    if (u.includes("siteverify")) {
      const params = new URLSearchParams(init.body);
      assert.equal(params.get("secret"), "secret");
      assert.equal(params.get("response"), "token-ok");
      return Response.json({ success: true, action: "lead", hostname: "www.assemble.capital" });
    }
    return new Response("{}", { status: 200 });
  };
  const accepted = await handleLead(leadRequest(investor({ email: "ada-turn@example.com", turnstileToken: "token-ok" }), "203.0.113.77"));
  assert.equal(accepted.status, 200, "a failed check releases the dedupe claim so the visitor can retry");

  globalThis.fetch = async () => Response.json({ success: true, action: "lead", hostname: "evil.example" });
  assert.equal((await verifyTurnstile("token-ok")).reason, "hostname");
});

test("the Vercel adapter preserves a bad-email 400 and a valid send", async () => {
  configureEmail();
  const calls = resendOk();
  async function invoke(body, method = "POST") {
    let status = 0;
    let payload = null;
    const headers = {};
    await handler(
      {
        method,
        url: "/api/lead",
        headers: { "content-type": "application/json", "x-forwarded-for": "203.0.113.15", host: "assemble.capital" },
        body,
      },
      {
        status(code) { status = code; return this; },
        setHeader(key, value) { headers[key] = value; },
        json(data) { payload = data; },
      },
    );
    return { status, payload, headers };
  }
  const bad = await invoke(investor({ email: "not-an-email" }));
  assert.equal(bad.status, 400);
  assert.deepEqual(bad.payload, { error: "invalid" });
  assert.equal(calls.length, 0);
  const ok = await invoke(investor({ email: "ada-adapter@example.com" }));
  assert.equal(ok.status, 200);
  assert.deepEqual(ok.payload, { ok: true });
  assert.equal(calls.length, 2);
});

test("GET exposes only the public Turnstile site key", async () => {
  process.env.RESEND_API_KEY = "re_secret";
  process.env.TURNSTILE_SECRET_KEY = "super-secret";
  process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = "site-public";
  const res = await handleLeadHttp(new Request("https://assemble.capital/api/lead"));
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.deepEqual(body, { turnstileSiteKey: "site-public" });
  const encoded = JSON.stringify(body);
  assert.equal(encoded.includes("super-secret"), false);
  assert.equal(encoded.includes("re_secret"), false);

  const denied = await handleLeadHttp(new Request("https://assemble.capital/api/lead", { method: "PUT" }));
  assert.equal(denied.status, 405);
});

test("honeypot is ignored and a deal submission keeps the brokerage name", async () => {
  configureEmail();
  const calls = resendOk();
  const bot = await handleLead(leadRequest(investor({ website: "https://spam.test", email: "not-an-email" })));
  assert.equal(bot.status, 200);
  assert.deepEqual(await bot.json(), { ok: true, ignored: true });
  assert.equal(calls.length, 0);

  const deal = await handleLead(leadRequest({
    context: "submit-a-deal",
    name: "Pat Example",
    company: "Example Brokerage",
    email: "pat@example.com",
    phone: "3105550199",
    address: "1 Main St",
    role: "Listing agent",
    consent: "yes",
    asking_price: "$2,000,000",
  }, "203.0.113.80"));
  assert.equal(deal.status, 200);
  assert.match(calls.at(-1).body.html, /Example Brokerage/);
  assert.match(calls.at(-1).body.subject, /1 Main St/);
});

test("the client ignores a second click while a submit is in flight", () => {
  const main = fs.readFileSync(new URL("../js/main.js", import.meta.url), "utf8");
  const deal = fs.readFileSync(new URL("../js/submit-deal.js", import.meta.url), "utf8");
  const contact = fs.readFileSync(new URL("../contact.html", import.meta.url), "utf8");
  const privacy = fs.readFileSync(new URL("../privacy.html", import.meta.url), "utf8");
  assert.match(main, /if \(inFlight\) return/);
  assert.match(deal, /if \(inFlight\) return/);
  assert.match(contact, /Are you an accredited investor\?/);
  assert.match(contact, /\$50,000 &ndash; \$100,000/);
  assert.match(contact, /name="website"/);
  assert.match(contact, /data-turnstile/);
  assert.match(contact, /Joining the network is not an offer, commitment, or investment\. It adds you to our contact list so a principal can follow up personally\./);
  assert.doesNotMatch(contact, /net worth/i);
  assert.match(privacy, /Some Site forms open a pre-filled message in your own email program/);
  const lock = { current: false };
  assert.equal(acquireSubmitLock(lock), true);
  assert.equal(acquireSubmitLock(lock), false);
  releaseSubmitLock(lock);
  assert.equal(acquireSubmitLock(lock), true);
});

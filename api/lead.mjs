// Vercel serverless entry for POST/GET /api/lead.
// Notification env (set in the Vercel project, not in this repo):
//   RESEND_API_KEY, LEAD_NOTIFY_TO, LEAD_NOTIFY_FROM
// Optional Turnstile (both keys, or neither):
//   NEXT_PUBLIC_TURNSTILE_SITE_KEY, TURNSTILE_SECRET_KEY
//   TURNSTILE_HOSTNAMES

import { handleLeadHttp } from "../lib/lead-handler.mjs";

export const config = {
  api: {
    bodyParser: {
      sizeLimit: "4mb",
    },
  },
};

function header(req, name) {
  const value = req.headers?.[name];
  if (Array.isArray(value)) return value.join(",");
  return value || "";
}

function rawBody(req) {
  if (req.method !== "POST") return undefined;
  const body = req.body;
  if (body == null || body === "") return "{}";
  if (typeof body === "string") return body;
  if (typeof Buffer !== "undefined" && Buffer.isBuffer(body)) return body.toString("utf8");
  return JSON.stringify(body);
}

export default async function handler(req, res) {
  const host = header(req, "x-forwarded-host") || header(req, "host") || "assemble.capital";
  const proto = header(req, "x-forwarded-proto") || "https";
  const headers = new Headers();
  const forwarded = header(req, "x-forwarded-for");
  const realIp = header(req, "x-real-ip");
  if (forwarded) headers.set("x-forwarded-for", forwarded);
  if (realIp) headers.set("x-real-ip", realIp);
  headers.set("content-type", header(req, "content-type") || "application/json");

  const request = new Request(`${proto}://${host}${req.url || "/api/lead"}`, {
    method: req.method,
    headers,
    body: rawBody(req),
  });
  const response = await handleLeadHttp(request);
  const payload = await response.json();
  res.status(response.status);
  const retry = response.headers.get("retry-after");
  if (retry) res.setHeader("retry-after", retry);
  const allow = response.headers.get("allow");
  if (allow) res.setHeader("Allow", allow);
  res.json(payload);
}

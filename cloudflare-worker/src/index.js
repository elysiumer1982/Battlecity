// BattleCity Gemini proxy — a tiny Cloudflare Worker in front of the Gemini OpenAI-compatible API.
// The BattleCity host calls this Worker (which runs on Cloudflare's network) so Gemini does not
// see the host's unsupported region. The Gemini key and the proxy token live only in Worker secrets.
//
// Endpoints:
//   GET  /health              -> {"ok":true,...}
//   POST /v1/chat/completions -> forwards a restricted OpenAI-compatible chat request to Gemini
//                                (Authorization: Bearer <PROXY_TOKEN> required)

const GEMINI_ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions";
const MAX_TOKENS_LIMIT = 4000;

function json(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...extraHeaders },
  });
}

function timingSafeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export default {
  // Weekly monitoring report: Cron Trigger "0 9 * * 1" (Monday 09:00 UTC) calls the
  // BattleCity monitoring report endpoint, which emails the summary via the host.
  async scheduled(event, env) {
    const url = (env.MONITOR_URL || "").trim();
    const token = (env.MONITOR_TOKEN || "").trim();
    if (!url || !token) return;
    try {
      await fetch(url, {
        method: "GET",
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: "application/json",
          "User-Agent": "BattleCity-Monitor-Cron/1.0",
        },
      });
    } catch (err) {
      console.log("battlecity monitoring report failed", String(err));
    }
  },

  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, "") || "/";

    if (request.method === "GET" && (path === "/" || path === "/health")) {
      return json({ ok: true, service: "battlecity-gemini-proxy" });
    }
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204 });
    }

    const chatPaths = new Set(["/v1/chat/completions", "/chat/completions", "/openai/chat/completions"]);
    if (request.method !== "POST" || !chatPaths.has(path)) {
      return json({ error: "not found" }, 404);
    }

    const proxyToken = (env.PROXY_TOKEN || "").trim();
    if (!proxyToken) return json({ error: "proxy token is not configured" }, 500);
    const auth = request.headers.get("Authorization") || "";
    const match = auth.match(/^Bearer\s+(.+)$/i);
    if (!match || !timingSafeEqual(match[1].trim(), proxyToken)) {
      return json({ error: "unauthorized" }, 401);
    }

    const geminiKey = (env.GEMINI_API_KEY || "").trim();
    if (!geminiKey) return json({ error: "gemini key is not configured" }, 500);

    let body;
    try {
      body = await request.json();
    } catch {
      return json({ error: "invalid JSON body" }, 400);
    }
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return json({ error: "body must be a JSON object" }, 400);
    }
    if (typeof body.model !== "string" || !/^gemini[-a-z0-9.]+$/i.test(body.model)) {
      return json({ error: "only gemini models are allowed" }, 400);
    }
    if (!Array.isArray(body.messages) || body.messages.length === 0) {
      return json({ error: "messages are required" }, 400);
    }

    let maxTokens = Number.isFinite(body.max_tokens) ? Math.trunc(body.max_tokens) : 1500;
    maxTokens = Math.max(1, Math.min(MAX_TOKENS_LIMIT, maxTokens));

    const upstreamBody = {
      model: body.model,
      messages: body.messages,
      temperature: Number.isFinite(body.temperature) ? body.temperature : 0.9,
      max_tokens: maxTokens,
      stream: false,
    };
    if (body.response_format && typeof body.response_format === "object") {
      upstreamBody.response_format = body.response_format;
    }

    let upstream;
    try {
      upstream = await fetch(GEMINI_ENDPOINT, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${geminiKey}`,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify(upstreamBody),
      });
    } catch (err) {
      return json({ error: "upstream request failed", detail: String(err) }, 502);
    }

    const text = await upstream.text();
    return new Response(text, {
      status: upstream.status,
      headers: {
        "Content-Type": upstream.headers.get("Content-Type") || "application/json; charset=utf-8",
        "Cache-Control": "no-store",
      },
    });
  },
};

import { verifyAsset, listAssets, OPERATIONS } from "./_capio.js";

// Best-effort protections (memory resets when the server restarts):
const hits = new Map();   // per-IP request counter
const cache = new Map();  // identical request results kept for 30 seconds, so providers are not hammered
const LIMIT = 20, WINDOW = 60_000, TTL = 30_000;

function fail(res, status, code, message, requestId) {
  res.status(status).json({ error: { code, message, requestId } });
}

export default async function handler(req, res) {
  const requestId = crypto.randomUUID();
  try {
    const url = new URL(req.url, "http://localhost");
    if (url.searchParams.get("list")) return res.status(200).json({ assets: listAssets(), operations: OPERATIONS });

    const ip = String(req.headers["x-forwarded-for"] || "unknown").split(",")[0].trim();
    const t = Date.now();
    const h = (hits.get(ip) || []).filter((x) => t - x < WINDOW);
    if (h.length >= LIMIT) return fail(res, 429, "RATE_LIMITED", "Too many requests. Try again in a minute.", requestId);
    hits.set(ip, [...h, t]);

    const symbol = (url.searchParams.get("symbol") || "").slice(0, 20);
    const operation = (url.searchParams.get("operation") || "").slice(0, 40);
    if (!symbol || !operation) return fail(res, 400, "MISSING_PARAMETER", "Both 'symbol' and 'operation' are required.", requestId);

    const key = symbol.toLowerCase() + "|" + operation;
    const hit = cache.get(key);
    if (hit && t - hit.at < TTL) return res.status(200).json({ ...hit.value, cached: true });

    const value = await verifyAsset(symbol, operation, { coingeckoKey: process.env.COINGECKO_API_KEY, solanaRpc: process.env.SOLANA_RPC_URL });
    cache.set(key, { at: t, value });
    return res.status(200).json(value);
  } catch (e) {
    if (e && e.status) return fail(res, e.status, e.code, e.message, requestId);
    console.error(requestId, e); // details stay in the server log only
    return fail(res, 500, "INTERNAL_ERROR", "Something went wrong on the server.", requestId);
  }
                                    }

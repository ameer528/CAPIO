import type { Observation } from "./types.ts";

type Fetch = (url: string, init?: any) => Promise<any>;
export interface CgConfig { baseUrl?: string; headers?: Record<string, string> }

// Reads CoinGecko's tokenized-asset market data (/rwas/markets). Works keyless today.
// Later, a paid/Analyst key can be passed in cfg (host and header name must be confirmed first).
export async function getCoinGeckoEvidence(cgId: string, f: Fetch = fetch, cfg: CgConfig = {}) {
  const base = cfg.baseUrl ?? "https://api.coingecko.com/api/v3";
  const retrievedAt = new Date().toISOString();
  const observations: Observation[] = [];
  const errors: { request: string; error: string }[] = [];

  let data: any = null;
  let last = "unknown error";
  for (let i = 0; i < 3 && data === null; i++) {
    try {
      const ctl = new AbortController();
      const t = setTimeout(() => ctl.abort(), 10000);
      const r = await f(`${base}/rwas/markets`, { signal: ctl.signal, headers: cfg.headers });
      clearTimeout(t);
      if (r.ok) { data = await r.json(); break; }
      last = `HTTP ${r.status}`;
      if (r.status < 500 && r.status !== 429) break;
    } catch (e) { last = String((e as Error).message ?? e); }
    await new Promise((res) => setTimeout(res, 500 * 2 ** i));
  }
  if (data === null) return { observations, errors: [{ request: "rwas/markets", error: last }] };
  if (!Array.isArray(data)) return { observations, errors: [{ request: "rwas/markets", error: "unexpected response shape (not a list)" }] };

  const row = data.find((x: any) => x?.id === cgId);
  if (!row) return { observations, errors: [{ request: "rwas/markets", error: `asset '${cgId}' not found in the returned list (the list may be partial)` }] };

  const m = row.tokenized_market_data;
  const price = m?.current_price;
  const ts = m?.last_updated;
  if (typeof price !== "number" || typeof ts !== "string" || Number.isNaN(Date.parse(ts))) {
    errors.push({ request: "rwas/markets", error: "row missing a numeric current_price or a valid last_updated" });
  } else {
    observations.push({
      provider: "coingecko", kind: "price", value: price, unit: "USD per share",
      observedAt: new Date(ts).toISOString(), retrievedAt,
      // Aggregated across all tokenized versions of this asset, not xStocks only. 24h volume is NOT liquidity.
      raw: { scope: "all_tokenized_versions", total_volume_24h: m.total_volume ?? null, market_cap: m.market_cap ?? null },
    });
  }
  return { observations, errors };
}

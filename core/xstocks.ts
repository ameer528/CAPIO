import type { Observation } from "./types.ts";

const BASE = "https://api.xstocks.fi/api/v2/public/assets";
type Fetch = (url: string, init?: any) => Promise<any>;

async function getJson(url: string, f: Fetch, tries = 3): Promise<{ ok: boolean; data?: any; error?: string }> {
  let last = "unknown error";
  for (let i = 0; i < tries; i++) {
    try {
      const ctl = new AbortController();
      const t = setTimeout(() => ctl.abort(), 8000);
      const r = await f(url, { signal: ctl.signal });
      clearTimeout(t);
      if (r.ok) return { ok: true, data: await r.json() };
      last = `HTTP ${r.status}`;
      if (r.status < 500 && r.status !== 429) break; // do not retry permanent errors
    } catch (e) { last = String((e as Error).message ?? e); }
    await new Promise((res) => setTimeout(res, 300 * 2 ** i)); // wait longer each retry
  }
  return { ok: false, error: last };
}

// Collects evidence from the xStocks issuer API. Never invents data: failures are returned as errors.
export async function getXStocksEvidence(symbol: string, f: Fetch = fetch) {
  const now = new Date().toISOString();
  const observations: Observation[] = [];
  const errors: { request: string; error: string }[] = [];
  // The xStocks responses contain NO timestamp, so we record retrieval time only and flag it.
  const noTs = { timestampSource: "retrieval_time_only" };

  const price = await getJson(`${BASE}/${symbol}/price-data`, f);
  if (price.ok && typeof price.data?.quote === "number")
    observations.push({ provider: "xstocks", kind: "price", value: price.data.quote, unit: "USD per share", observedAt: now, retrievedAt: now, raw: { ...price.data, ...noTs } });
  else errors.push({ request: "price-data", error: price.ok ? "response had no numeric 'quote'" : price.error! });

  const mult = await getJson(`${BASE}/${symbol}/multiplier?network=Solana`, f);
  if (mult.ok && typeof mult.data?.currentMultiplier === "number") {
    const pending = !(mult.data.newMultiplier === 0 && mult.data.activationDateTime === 0);
    observations.push({ provider: "xstocks", kind: "multiplier", value: mult.data.currentMultiplier, observedAt: now, retrievedAt: now, raw: { ...mult.data, pendingChange: pending, ...noTs } });
  } else errors.push({ request: "multiplier", error: mult.ok ? "response had no numeric 'currentMultiplier'" : mult.error! });

  const hist = await getJson(`${BASE}/${symbol}/multiplier/history?network=Solana`, f);
  const history = hist.ok && Array.isArray(hist.data?.nodes) ? hist.data.nodes : null;
  if (!history) errors.push({ request: "multiplier-history", error: hist.ok ? "response had no 'nodes' list" : hist.error! });

  return { observations, multiplierHistory: history, errors };
  }

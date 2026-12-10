// GENERATED from the core/*.ts files. Do not edit by hand.

// ---- xstocks ----


const BASE = "https://api.xstocks.fi/api/v2/public/assets";

async function getJson(url , f , tries = 3) {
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
 } catch (e) { last = String((e ).message ?? e); }
 await new Promise((res) => setTimeout(res, 300 * 2 ** i)); // wait longer each retry
 }
 return { ok: false, error: last };
}

// Collects evidence from the xStocks issuer API. Never invents data: failures are returned as errors.
async function getXStocksEvidence(symbol , f = fetch) {
 const now = new Date().toISOString();
 const observations = [];
 const errors = [];
 // The xStocks responses contain NO timestamp, so we record retrieval time only and flag it.
 const noTs = { timestampSource: "retrieval_time_only" };

 const price = await getJson(`${BASE}/${symbol}/price-data`, f);
 if (price.ok && typeof price.data?.quote === "number")
 observations.push({ provider: "xstocks", kind: "price", value: price.data.quote, unit: "USD per share", observedAt: now, retrievedAt: now, raw: { ...price.data, ...noTs } });
 else errors.push({ request: "price-data", error: price.ok ? "response had no numeric 'quote'" : price.error });

 const mult = await getJson(`${BASE}/${symbol}/multiplier?network=Solana`, f);
 if (mult.ok && typeof mult.data?.currentMultiplier === "number") {
 const pending = !(mult.data.newMultiplier === 0 && mult.data.activationDateTime === 0);
 observations.push({ provider: "xstocks", kind: "multiplier", value: mult.data.currentMultiplier, observedAt: now, retrievedAt: now, raw: { ...mult.data, pendingChange: pending, ...noTs } });
 } else errors.push({ request: "multiplier", error: mult.ok ? "response had no numeric 'currentMultiplier'" : mult.error });

 const hist = await getJson(`${BASE}/${symbol}/multiplier/history?network=Solana`, f);
 const history = hist.ok && Array.isArray(hist.data?.nodes) ? hist.data.nodes : null;
 if (!history) errors.push({ request: "multiplier-history", error: hist.ok ? "response had no 'nodes' list" : hist.error });

 return { observations, multiplierHistory: history, errors };
}


// ---- coingecko ----


// Reads CoinGecko's tokenized-asset market data (/rwas/markets). Works keyless today.
// Later, a paid/Analyst key can be passed in cfg (host and header name must be confirmed first).
async function getCoinGeckoEvidence(cgId , f = fetch, cfg = {}) {
 const base = cfg.baseUrl ?? "https://api.coingecko.com/api/v3";
 const retrievedAt = new Date().toISOString();
 const observations = [];
 const errors = [];

 let data = null;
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
 } catch (e) { last = String((e ).message ?? e); }
 await new Promise((res) => setTimeout(res, 500 * 2 ** i));
 }
 if (data === null) return { observations, errors: [{ request: "rwas/markets", error: last }] };
 if (!Array.isArray(data)) return { observations, errors: [{ request: "rwas/markets", error: "unexpected response shape (not a list)" }] };

 const row = data.find((x ) => x?.id === cgId);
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


// ---- solana ----


// Asks Solana whether the mint account exists and is a token mint. Existence does NOT prove issuer legitimacy.
async function getMintEvidence(mint , rpcUrl = "https://api.mainnet-beta.solana.com", f = fetch) {
 const retrievedAt = new Date().toISOString();
 const observations = [];
 try {
 const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 8000);
 const r = await f(rpcUrl, { method: "POST", signal: ctl.signal, headers: { "content-type": "application/json" },
 body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getAccountInfo", params: [mint, { encoding: "jsonParsed" }] }) });
 clearTimeout(t);
 if (!r.ok) return { observations, errors: [{ request: "getAccountInfo", error: `HTTP ${r.status}` }] };
 const j = await r.json();
 if (j.error) return { observations, errors: [{ request: "getAccountInfo", error: String(j.error.message ?? "rpc error") }] };
 const v = j.result?.value;
 if (v === null || v === undefined) return { observations, errors: [{ request: "getAccountInfo", error: "account not found on chain" }] };
 const parsed = v.data?.parsed;
 if (parsed?.type !== "mint") return { observations, errors: [{ request: "getAccountInfo", error: "account exists but is not a token mint" }] };
 const exts = Array.isArray(parsed.info?.extensions) ? parsed.info.extensions.map((e ) => e.extension) : [];
 observations.push({ provider: "solana-rpc", kind: "mint", value: mint, observedAt: retrievedAt, retrievedAt,
 raw: { tokenProgram: v.owner, decimals: parsed.info?.decimals ?? null, supplyRaw: parsed.info?.supply ?? null, extensions: exts,
 slot: j.result?.context?.slot ?? null, rpc: new URL(rpcUrl).host, network: "mainnet-beta" } });
 return { observations, errors: [] };
 } catch (e) { return { observations, errors: [{ request: "getAccountInfo", error: String((e ).message ?? e) }] }; }
}


// ---- geckoterminal ----


// DEX evidence. Reported pool reserves are NOT guaranteed executable liquidity.
async function getGeckoTerminalEvidence(mint , multiplier , f = fetch) {
 const retrievedAt = new Date().toISOString();
 const observations = [];
 try {
 const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 8000);
 const r = await f(`https://api.geckoterminal.com/api/v2/networks/solana/tokens/${mint}`, { signal: ctl.signal, headers: { accept: "application/json" } });
 clearTimeout(t);
 if (!r.ok) return { observations, errors: [{ request: "token", error: `HTTP ${r.status}` }] };
 const a = (await r.json())?.data?.attributes;
 if (!a) return { observations, errors: [{ request: "token", error: "response had no data.attributes" }] };
 const price = a.price_usd == null ? NaN : Number(a.price_usd);
 const reserve = a.total_reserve_in_usd == null ? NaN : Number(a.total_reserve_in_usd);
 const noTs = { timestampSource: "retrieval_time_only" };
 if (Number.isFinite(price)) {
 // Only labelled "per share" when the multiplier is exactly 1; otherwise it is left incomparable on purpose.
 const unit = multiplier === 1 ? "USD per share" : `USD per token (multiplier ${multiplier ?? "unverified"}, not converted)`;
 observations.push({ provider: "geckoterminal", kind: "price", value: price, unit, observedAt: retrievedAt, retrievedAt,
 raw: { ...noTs, volume24hUsd: a.volume_usd?.h24 ?? null } });
 }
 if (Number.isFinite(reserve))
 observations.push({ provider: "geckoterminal", kind: "liquidity", value: reserve, unit: "USD", observedAt: retrievedAt, retrievedAt,
 raw: { ...noTs, basis: "total_reserve_in_usd (reported, not executable)" } });
 return { observations, errors: [] };
 } catch (e) { return { observations, errors: [{ request: "token", error: String((e ).message ?? e) }] }; }
}


// ---- registry ----


const ISSUER_LIST = "xStocks public asset list (issuer API), checked 9 Dec 2026";
// Only assets whose existence and Solana address were actually seen in real data.
const REGISTRY = [
 { symbol: "TSLAx", name: "Tesla xStock", underlying: "TSLA", issuer: "xStocks (Backed Finance)", network: "solana",
 mint: "XsDoVfqeBukxuZHWhdvWHBhgEHjGNst4MLodqsJHzoB", decimals: 8, registeredMultiplier: 1, coingeckoId: "tesla",
 mintSource: "Same address on several third-party explorers and market sites; multiplier 1 seen from xStocks API on 9 Dec 2026. Not yet matched against the xStocks asset list." },
 { symbol: "XLVx", name: "State Street Health Care Select Sector SPDR xStock", underlying: "XLV", issuer: "xStocks (Backed Finance)", network: "solana",
 mint: "XsoRzfxCbygPoqB1D8pBqo95VpcP9fwMo7cLHkTuHnV", decimals: 8, registeredMultiplier: null, coingeckoId: null, mintSource: ISSUER_LIST },
 { symbol: "UMCx", name: "United Microelectronics xStock", underlying: "UMC", issuer: "xStocks (Backed Finance)", network: "solana",
 mint: "XsGoX8SRNVheDm4jUCYRxzxQeEtSMsEy9GkCV9uuSEX", decimals: null, registeredMultiplier: null, coingeckoId: null, mintSource: ISSUER_LIST },
 { symbol: "CRMLx", name: "Critical Metals xStock", underlying: "CRML", issuer: "xStocks (Backed Finance)", network: "solana",
 mint: "XscX2qU1DJKPBpQsQ62tHPzgJ3ktogCnFoW1eXPtyKM", decimals: null, registeredMultiplier: null, coingeckoId: null, mintSource: ISSUER_LIST },
];


export { getXStocksEvidence, getCoinGeckoEvidence, getMintEvidence, getGeckoTerminalEvidence, REGISTRY };

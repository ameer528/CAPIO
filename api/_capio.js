// GENERATED from the core/*.ts files. Do not edit by hand.

// ---- canonical ----
function canonicalize(value ) {
 if (value === null) return "null";
 if (typeof value === "number") {
 if (!Number.isFinite(value)) throw new Error("Non-finite number not allowed");
 return JSON.stringify(value);
 }
 if (typeof value === "string" || typeof value === "boolean") return JSON.stringify(value);
 if (Array.isArray(value)) return "[" + value.map(canonicalize).join(",") + "]";
 if (typeof value === "object") {
 const o = value ;
 const keys = Object.keys(o).filter((k) => o[k] !== undefined).sort();
 return "{" + keys.map((k) => JSON.stringify(k) + ":" + canonicalize(o[k])).join(",") + "}";
 }
 throw new Error("Unsupported type: " + typeof value);
}

async function sha256Hex(text ) {
 const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
 return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// ---- checks ----
const ageSec = (o , now ) => (now.getTime() - new Date(o.observedAt).getTime()) / 1000;
const mk = (c , now ) => ({ ...c, timestamp: now.toISOString() });

function checkIdentity(a , obs , now ) {
 const mint = obs.find((o) => o.kind === "mint");
 if (!mint || mint.value === null)
 return mk({ id: "identity.mint_exists", category: "identity", status: "UNKNOWN", rule: "Mint account must be observed on-chain", explanation: "No on-chain mint observation available.", observations: [] }, now);
 if (!a.registeredMint)
 return mk({ id: "identity.mint_registered", category: "identity", status: "UNKNOWN", rule: "Mint must match registry entry", explanation: "Asset has no registered mint to compare against.", observations: [mint.provider] }, now);
 const ok = mint.value === a.registeredMint && a.mint === a.registeredMint;
 return mk({ id: "identity.mint_match", category: "identity", status: ok ? "PASS" : "FAIL", rule: "Observed mint must equal registered mint", explanation: ok ? "Observed mint matches registry. This does not prove issuer legitimacy." : "Observed mint differs from registered mint.", observations: [mint.provider] }, now);
}

function checkMultiplier(a , obs , p , now ) {
 const m = obs.find((o) => o.kind === "multiplier");
 if (!m || typeof m.value !== "number" || a.registeredMultiplier === null)
 return mk({ id: "multiplier.consistency", category: "multiplier", status: "UNKNOWN", rule: "Observed multiplier must be available and comparable to registry", explanation: "Multiplier not verifiable; it is NOT assumed to be 1.", observations: m ? [m.provider] : [] }, now);
 const drift = (Math.abs(m.value - a.registeredMultiplier) / a.registeredMultiplier) * 100;
 const ok = drift <= p.thresholds.maxMultiplierDriftPct;
 return mk({ id: "multiplier.consistency", category: "multiplier", status: ok ? "PASS" : "FAIL", rule: `Drift <= ${p.thresholds.maxMultiplierDriftPct}%`, explanation: `Observed ${m.value} vs registered ${a.registeredMultiplier} (drift ${drift.toFixed(4)}%). Possible corporate action or unit mismatch if failing.`, observations: [m.provider] }, now);
}

function checkFreshness(obs , p , now ) {
 const prices = obs.filter((o) => o.kind === "price");
 if (!prices.length)
 return mk({ id: "freshness.price", category: "freshness", status: "UNKNOWN", rule: "At least one price observation required", explanation: "No price observations.", observations: [] }, now);
 // Prices with no source timestamp (retrieval time only) cannot prove how fresh they are.
 const dated = prices.filter((o) => (o.raw )?.timestampSource !== "retrieval_time_only");
 if (!dated.length)
 return mk({ id: "freshness.price", category: "freshness", status: "UNKNOWN", rule: "A price with a source-provided timestamp is required", explanation: "No price source provided a timestamp, so its age cannot be established.", observations: prices.map((o) => o.provider) }, now);
 const youngest = Math.min(...dated.map((o) => ageSec(o, now)));
 const status = youngest > p.thresholds.blockPriceAgeSec ? "FAIL" : youngest > p.thresholds.maxPriceAgeSec ? "WARNING" : "PASS";
 return mk({ id: "freshness.price", category: "freshness", status, rule: `Warn > ${p.thresholds.maxPriceAgeSec}s, fail > ${p.thresholds.blockPriceAgeSec}s`, explanation: `Freshest timestamped price is ${Math.round(youngest)}s old.`, observations: dated.map((o) => o.provider) }, now);
}

function checkPrice(obs , p , now ) {
 const prices = obs.filter((o) => o.kind === "price" && typeof o.value === "number");
 if (prices.length < 2)
 return mk({ id: "price.agreement", category: "price", status: "UNKNOWN", rule: "Two independent comparable prices required", explanation: "Fewer than two price sources; agreement cannot be assessed.", observations: prices.map((o) => o.provider) }, now);
 const units = new Set(prices.map((o) => o.unit ?? "unspecified"));
 if (units.size > 1 || units.has("unspecified"))
 return mk({ id: "price.agreement", category: "price", status: "UNKNOWN", rule: "Prices must share the same unit to be compared", explanation: `Incompatible or unspecified units (${[...units].join(", ")}); not compared.`, observations: prices.map((o) => o.provider) }, now);
 const vals = prices.map((o) => o.value );
 const lo = Math.min(...vals), hi = Math.max(...vals);
 const diff = lo > 0 ? ((hi - lo) / lo) * 100 : Infinity;
 const status = diff > p.thresholds.blockPriceDiffPct ? "FAIL" : diff > p.thresholds.warnPriceDiffPct ? "WARNING" : "PASS";
 return mk({ id: "price.agreement", category: "price", status, rule: `Warn > ${p.thresholds.warnPriceDiffPct}%, fail > ${p.thresholds.blockPriceDiffPct}%`, explanation: `Max spread between sources is ${diff.toFixed(3)}%.`, observations: prices.map((o) => o.provider) }, now);
}

function checkLiquidity(obs , now ) {
 const l = obs.find((o) => o.kind === "liquidity");
 if (!l || l.value === null)
 return mk({ id: "liquidity.evidence", category: "liquidity", status: "UNKNOWN", rule: "Liquidity observation required", explanation: "Liquidity data unavailable. This is NOT treated as zero liquidity.", observations: [] }, now);
 const v = Number(l.value);
 return mk({ id: "liquidity.evidence", category: "liquidity", status: v > 0 ? "PASS" : "FAIL", rule: "Reported pool liquidity must be > 0", explanation: v > 0 ? "Pool liquidity reported. This does not guarantee any size can be executed." : "Source reports zero liquidity.", observations: [l.provider] }, now);
}

// ---- policy ----
// Deterministic: same checks + same policy => same decision. No AI involved.
function decide(checks , p ) {
 let blocked = false, insufficient = false, caution = false;
 const reasons = [];
 for (const c of checks) {
 if (c.status === "FAIL") {
 const a = p.onFail[c.category];
 if (a === "BLOCK") { blocked = true; reasons.push(`${c.id}: FAIL -> BLOCK`); }
 else if (a === "CAUTION") { caution = true; reasons.push(`${c.id}: FAIL -> CAUTION`); }
 } else if (c.status === "WARNING") {
 caution = true; reasons.push(`${c.id}: WARNING -> CAUTION`);
 } else if (c.status === "UNKNOWN") {
 const a = p.onUnknown[c.category];
 if (a === "INSUFFICIENT_EVIDENCE") { insufficient = true; reasons.push(`${c.id}: UNKNOWN -> INSUFFICIENT_EVIDENCE`); }
 else if (a === "CAUTION") { caution = true; reasons.push(`${c.id}: UNKNOWN -> CAUTION`); }
 }
 }
 const decision = blocked ? "BLOCK" : insufficient ? "INSUFFICIENT_EVIDENCE" : caution ? "CAUTION" : "PASS";
 return { decision, reasons };
}

const base = { maxPriceAgeSec: 300, blockPriceAgeSec: 3600, warnPriceDiffPct: 0.5, blockPriceDiffPct: 2, maxMultiplierDriftPct: 0.0001 };
const POLICIES = {
 wallet_display: { id: "wallet_display", version: 1, operation: "wallet_display", thresholds: { ...base, blockPriceAgeSec: 86400, blockPriceDiffPct: 5 },
 onFail: { identity: "BLOCK", multiplier: "BLOCK", price: "CAUTION", freshness: "CAUTION", liquidity: "IGNORE" },
 onUnknown: { identity: "INSUFFICIENT_EVIDENCE", multiplier: "INSUFFICIENT_EVIDENCE", price: "CAUTION", freshness: "CAUTION", liquidity: "IGNORE" } },
 collateral_valuation: { id: "collateral_valuation", version: 1, operation: "collateral_valuation", thresholds: base,
 onFail: { identity: "BLOCK", multiplier: "BLOCK", price: "BLOCK", freshness: "BLOCK", liquidity: "BLOCK" },
 onUnknown: { identity: "INSUFFICIENT_EVIDENCE", multiplier: "INSUFFICIENT_EVIDENCE", price: "INSUFFICIENT_EVIDENCE", freshness: "INSUFFICIENT_EVIDENCE", liquidity: "INSUFFICIENT_EVIDENCE" } },
};

// ---- receipt ----
async function buildReceipt(body ) {
 const receipt = { schemaVersion: "1.0", ...body };
 const hash = await sha256Hex(canonicalize(receipt));
 return { receipt, hash, hashAlgorithm: "SHA-256" };
}
// Integrity only: proves content unchanged since hashing, NOT that the data is true.
async function verifyReceiptHash(receipt , expected ) {
 return (await sha256Hex(canonicalize(receipt))) === expected;
}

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

// ---- verify ----
const OPERATIONS = Object.keys(POLICIES);

function listAssets() {
 return REGISTRY.map((a) => ({ symbol: a.symbol, name: a.name, underlying: a.underlying, mint: a.mint, hasCoinGeckoId: !!a.coingeckoId }));
}

async function verifyAsset(symbol , operation , deps = {}) {
 const f = deps.fetch ?? fetch;
 const now = deps.now ?? new Date();
 const reg = REGISTRY.find((a) => a.symbol.toLowerCase() === symbol.toLowerCase());
 if (!reg) throw Object.assign(new Error("Unknown asset"), { code: "ASSET_NOT_FOUND", status: 404 });
 const policy = POLICIES[operation];
 if (!policy) throw Object.assign(new Error("Unknown operation"), { code: "OPERATION_NOT_FOUND", status: 400 });

 const providerErrors = [];
 const note = (provider , errs ) => errs.forEach((e) => providerErrors.push({ provider, ...e }));

 const xs = await getXStocksEvidence(reg.symbol, f);
 note("xstocks", xs.errors);
 const xsMult = xs.observations.find((o) => o.kind === "multiplier");
 const [sol, gt, cg] = await Promise.all([
 getMintEvidence(reg.mint, deps.solanaRpc, f),
 getGeckoTerminalEvidence(reg.mint, typeof xsMult?.value === "number" ? xsMult.value : null, f),
 (async () => {
 if (!reg.coingeckoId) return { observations: [] , errors: [{ request: "lookup", error: "no CoinGecko id registered for this asset" }] };
 if (deps.coingeckoKey) {
 const keyed = await getCoinGeckoEvidence(reg.coingeckoId, f, { baseUrl: "https://pro-api.coingecko.com/api/v3", header

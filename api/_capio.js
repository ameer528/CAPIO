// GENERATED from the core/*.ts files. Do not edit by hand.
import { canonicalize, sha256Hex, checkIdentity, checkMultiplier, checkFreshness, checkPrice, checkLiquidity, decide, POLICIES, buildReceipt, verifyReceiptHash } from "./_checks.js";
import { getXStocksEvidence, getCoinGeckoEvidence, getMintEvidence, getGeckoTerminalEvidence, REGISTRY } from "./_providers.js";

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
 const keyed = await getCoinGeckoEvidence(reg.coingeckoId, f, { baseUrl: "https://pro-api.coingecko.com/api/v3", headers: { "x-cg-pro-api-key": deps.coingeckoKey } });
 if (keyed.observations.length) return keyed;
 const free = await getCoinGeckoEvidence(reg.coingeckoId, f);
 return { observations: free.observations, errors: [...keyed.errors.map((e) => ({ ...e, error: "with API key: " + e.error })), ...free.errors] };
 }
 return getCoinGeckoEvidence(reg.coingeckoId, f);
 })(),
 ]);
 note("solana-rpc", sol.errors); note("geckoterminal", gt.errors); note("coingecko", cg.errors);

 const obs = [...xs.observations, ...cg.observations, ...sol.observations, ...gt.observations];
 const asset = { id: `solana:${reg.mint}`, ticker: reg.symbol, issuer: reg.issuer, network: reg.network, mint: reg.mint, registeredMint: reg.mint, registeredMultiplier: reg.registeredMultiplier };

 const checks = [checkIdentity(asset, obs, now), checkMultiplier(asset, obs, policy, now), checkFreshness(obs, policy, now), checkPrice(obs, policy, now), checkLiquidity(obs, now)];
 if ((xsMult?.raw )?.pendingChange)
 checks.push({ id: "multiplier.pending_change", category: "multiplier", status: "WARNING", rule: "No scheduled multiplier change", explanation: "The issuer reports a scheduled multiplier change (possible corporate action).", observations: ["xstocks"], timestamp: now.toISOString() });

 const { decision, reasons } = decide(checks, policy);
 const avail = (p ) => (obs.some((o) => o.provider === p) ? (providerErrors.some((e) => e.provider === p) ? "partial" : "available") : "unavailable");
 const failed = checks.filter((c) => c.status === "FAIL").map((c) => c.id);
 const warnings = checks.filter((c) => c.status === "WARNING").map((c) => c.id);
 const unknown = checks.filter((c) => c.status === "UNKNOWN").map((c) => c.id);
 const explanation = `Decision ${decision} for operation '${operation}' under policy ${policy.id} v${policy.version}. ` +
 (reasons.length ? "Rules triggered: " + reasons.join("; ") + "." : "No rule raised a concern.") +
 (unknown.length ? ` Evidence missing or not comparable: ${unknown.join(", ")}.` : "");

 const { receipt, hash, hashAlgorithm } = await buildReceipt({
 receiptId: crypto.randomUUID(), verifiedAt: now.toISOString(),
 asset: { id: asset.id, name: reg.name, ticker: reg.symbol, underlying: reg.underlying, issuer: reg.issuer, network: reg.network, mint: reg.mint, mintSource: reg.mintSource, registeredMultiplier: reg.registeredMultiplier },
 operation, decision, policy: { id: policy.id, version: policy.version, thresholds: policy.thresholds },
 checks, failedChecks: failed, warnings, insufficientEvidence: unknown, reasons, explanation,
 observations: obs, multiplierHistory: xs.multiplierHistory,
 unitEvidence: { note: "Raw on-chain amounts and displayed amounts differ by decimals and any multiplier. CAPIO does not convert balances; it only checks that the multiplier is the registered one.", observedMultiplier: xsMult?.value ?? null, onChain: sol.observations[0]?.raw ?? null },
 providerErrors, dataAvailability: { xstocks: avail("xstocks"), coingecko: avail("coingecko"), "solana-rpc": avail("solana-rpc"), geckoterminal: avail("geckoterminal") },
 limitations: ["The hash shows this receipt was not altered after creation. It does not prove the data is true.", "A mint existing on Solana does not prove the issuer is legitimate or the asset is fully backed.", "Reported pool reserves are not guaranteed executable liquidity.", "xStocks and GeckoTerminal responses carry no source timestamp; their age is unknown."],
 });
 return { receipt, hash, hashAlgorithm };
}


export { verifyAsset, listAssets, OPERATIONS, canonicalize, sha256Hex, verifyReceiptHash };


// GENERATED from the core/*.ts files. Do not edit by hand.
import { canonicalize, sha256Hex, checkIdentity, checkMultiplier, checkFreshness, checkPrice, checkLiquidity, decide, POLICIES, buildReceipt, verifyReceiptHash } from "./_checks.js";
import { getXStocksEvidence, getCoinGeckoEvidence, getMintEvidence, getGeckoTerminalEvidence, REGISTRY } from "./_providers.js";

// ---- investigate ----
// Explains a finished receipt. Read-only: it returns new text and never touches the receipt or the decision.

function investigate(receipt ) {
 const out = [];
 const checks = receipt.checks ?? [];
 const obs = receipt.observations ?? [];
 const errs = receipt.providerErrors ?? [];
 const c = (id ) => checks.find((x) => x.id.startsWith(id));
 const prices = obs.filter((o) => o.kind === "price");
 const fmt = (o ) => `${o.provider}: ${o.value} (${o.unit ?? "no unit"})`;
 const errFor = (p ) => errs.filter((e) => e.provider === p).map((e) => `${e.request}: ${e.error}`);

 const id = c("identity");
 if (id && id.status !== "PASS") out.push({ id: "identity", title: id.status === "FAIL" ? "Token identity mismatch" : "Token identity not confirmed", level: id.status === "FAIL" ? "critical" : "attention",
 known: [`Registry address: ${receipt.asset.mint}`, ...errFor("solana-rpc")], uncertain: ["Whether this address is the genuine issuer token."], needed: ["A successful on-chain lookup of the mint", "Issuer confirmation of the address"] });

 const m = c("multiplier.consistency");
 if (m && m.status === "FAIL") out.push({ id: "multiplier", title: "Multiplier differs from the registered value", level: "critical",
 known: [m.explanation, `Issuer reports ${receipt.multiplierHistory?.length ?? 0} past multiplier change(s).`], uncertain: ["Whether this is a corporate action (split or similar) or a unit mismatch between sources."], needed: ["Issuer corporate-action notice", "Updated registry value once confirmed"] });
 else if (m && m.status === "UNKNOWN") out.push({ id: "multiplier", title: "Multiplier could not be verified", level: "attention",
 known: [`Registered multiplier: ${receipt.asset.registeredMultiplier ?? "none on record"}`, ...errFor("xstocks")], uncertain: ["The economic unit of one token. CAPIO does not assume it is 1."], needed: ["A multiplier from the issuer", "A registry entry for this asset's multiplier"] });
 const pc = c("multiplier.pending_change");
 if (pc) out.push({ id: "pending", title: "Issuer reports a scheduled multiplier change", level: "attention", known: [pc.explanation], uncertain: ["When it takes effect and what it means for the token's economic unit."], needed: ["Issuer announcement of the change"] });

 const fr = c("freshness");
 if (fr && fr.status !== "PASS") out.push({ id: "freshness", title: fr.status === "UNKNOWN" ? "Price age cannot be established" : "Price may be stale", level: fr.status === "FAIL" ? "critical" : "attention",
 known: [fr.explanation, ...prices.map((o) => `${o.provider}: ${(o.raw?.timestampSource === "retrieval_time_only") ? "no source timestamp" : "observed " + o.observedAt}`)], uncertain: ["How old the undated prices really are."], needed: ["A price source that provides its own timestamp", "A fresher observation"] });

 const pr = c("price");
 if (pr && pr.status !== "PASS") out.push({ id: "price", title: pr.status === "UNKNOWN" ? "Prices could not be compared" : "Price sources disagree", level: pr.status === "FAIL" ? "critical" : "attention",
 known: [pr.explanation, ...prices.map(fmt)], uncertain: ["CoinGecko's figure covers all tokenized versions of the asset, not only this token, so differences can be partly structural."], needed: ["A second independent price in the same unit", "Observations taken closer together in time"] });

 const lq = c("liquidity");
 if (lq && lq.status !== "PASS") out.push({ id: "liquidity", title: lq.status === "UNKNOWN" ? "No liquidity evidence" : "Zero liquidity reported", level: lq.status === "FAIL" ? "critical" : "attention",
 known: [lq.explanation, ...errFor("geckoterminal")], uncertain: ["Whether the token can be sold at all. Missing data is not the same as zero liquidity."], needed: ["Pool data from a DEX source", "Depth data for the size being considered"] });

 const down = Object.entries(receipt.dataAvailability ?? {}).filter(([, s]) => s === "unavailable").map(([p]) => p);
 if (down.length) out.push({ id: "sources", title: "Some data sources returned nothing", level: "info", known: down.map((p) => `${p}: ${errFor(p).join("; ") || "no data"}`), uncertain: ["Whether the gap is temporary or the source does not cover this asset."], needed: ["Retry later", "An alternative provider"] });

 const summary = out.length ? `${out.length} point(s) worth attention. The decision above came from fixed rules, and this explanation cannot change it.` : "No concerns found: every check passed on the evidence available.";
 return { summary, findings: out, note: "Explanation only. It does not alter the decision or the receipt." };
}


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
 return { receipt, hash, hashAlgorithm, investigation: investigate(receipt) };
}


export { verifyAsset, listAssets, OPERATIONS, canonicalize, sha256Hex, verifyReceiptHash };

// GENERATED from the core/*.ts files. Do not edit by hand.

// ---- canonical ----
// Canonical JSON: keys sorted, no whitespace, so the same content always gives the same hash.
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


export { canonicalize, sha256Hex, checkIdentity, checkMultiplier, checkFreshness, checkPrice, checkLiquidity, decide, POLICIES, buildReceipt, verifyReceiptHash };

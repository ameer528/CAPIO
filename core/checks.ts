import type { Asset, Check, Observation, Policy } from "./types.ts";

const ageSec = (o: Observation, now: Date) => (now.getTime() - new Date(o.observedAt).getTime()) / 1000;
const mk = (c: Omit<Check, "timestamp">, now: Date): Check => ({ ...c, timestamp: now.toISOString() });

export function checkIdentity(a: Asset, obs: Observation[], now: Date): Check {
  const mint = obs.find((o) => o.kind === "mint");
  if (!mint || mint.value === null)
    return mk({ id: "identity.mint_exists", category: "identity", status: "UNKNOWN", rule: "Mint account must be observed on-chain", explanation: "No on-chain mint observation available.", observations: [] }, now);
  if (!a.registeredMint)
    return mk({ id: "identity.mint_registered", category: "identity", status: "UNKNOWN", rule: "Mint must match registry entry", explanation: "Asset has no registered mint to compare against.", observations: [mint.provider] }, now);
  const ok = mint.value === a.registeredMint && a.mint === a.registeredMint;
  return mk({ id: "identity.mint_match", category: "identity", status: ok ? "PASS" : "FAIL", rule: "Observed mint must equal registered mint", explanation: ok ? "Observed mint matches registry. This does not prove issuer legitimacy." : "Observed mint differs from registered mint.", observations: [mint.provider] }, now);
}

export function checkMultiplier(a: Asset, obs: Observation[], p: Policy, now: Date): Check {
  const m = obs.find((o) => o.kind === "multiplier");
  if (!m || typeof m.value !== "number" || a.registeredMultiplier === null)
    return mk({ id: "multiplier.consistency", category: "multiplier", status: "UNKNOWN", rule: "Observed multiplier must be available and comparable to registry", explanation: "Multiplier not verifiable; it is NOT assumed to be 1.", observations: m ? [m.provider] : [] }, now);
  const drift = (Math.abs(m.value - a.registeredMultiplier) / a.registeredMultiplier) * 100;
  const ok = drift <= p.thresholds.maxMultiplierDriftPct;
  return mk({ id: "multiplier.consistency", category: "multiplier", status: ok ? "PASS" : "FAIL", rule: `Drift <= ${p.thresholds.maxMultiplierDriftPct}%`, explanation: `Observed ${m.value} vs registered ${a.registeredMultiplier} (drift ${drift.toFixed(4)}%). Possible corporate action or unit mismatch if failing.`, observations: [m.provider] }, now);
}

export function checkFreshness(obs: Observation[], p: Policy, now: Date): Check {
  const prices = obs.filter((o) => o.kind === "price");
  if (!prices.length)
    return mk({ id: "freshness.price", category: "freshness", status: "UNKNOWN", rule: "At least one price observation required", explanation: "No price observations.", observations: [] }, now);
  // Prices with no source timestamp (retrieval time only) cannot prove how fresh they are.
  const dated = prices.filter((o) => (o.raw as any)?.timestampSource !== "retrieval_time_only");
  if (!dated.length)
    return mk({ id: "freshness.price", category: "freshness", status: "UNKNOWN", rule: "A price with a source-provided timestamp is required", explanation: "No price source provided a timestamp, so its age cannot be established.", observations: prices.map((o) => o.provider) }, now);
  const youngest = Math.min(...dated.map((o) => ageSec(o, now)));
  const status = youngest > p.thresholds.blockPriceAgeSec ? "FAIL" : youngest > p.thresholds.maxPriceAgeSec ? "WARNING" : "PASS";
  return mk({ id: "freshness.price", category: "freshness", status, rule: `Warn > ${p.thresholds.maxPriceAgeSec}s, fail > ${p.thresholds.blockPriceAgeSec}s`, explanation: `Freshest timestamped price is ${Math.round(youngest)}s old.`, observations: dated.map((o) => o.provider) }, now);
}

export function checkPrice(obs: Observation[], p: Policy, now: Date): Check {
  const prices = obs.filter((o) => o.kind === "price" && typeof o.value === "number");
  if (prices.length < 2)
    return mk({ id: "price.agreement", category: "price", status: "UNKNOWN", rule: "Two independent comparable prices required", explanation: "Fewer than two price sources; agreement cannot be assessed.", observations: prices.map((o) => o.provider) }, now);
  const units = new Set(prices.map((o) => o.unit ?? "unspecified"));
  if (units.size > 1 || units.has("unspecified"))
    return mk({ id: "price.agreement", category: "price", status: "UNKNOWN", rule: "Prices must share the same unit to be compared", explanation: `Incompatible or unspecified units (${[...units].join(", ")}); not compared.`, observations: prices.map((o) => o.provider) }, now);
  const vals = prices.map((o) => o.value as number);
  const lo = Math.min(...vals), hi = Math.max(...vals);
  const diff = lo > 0 ? ((hi - lo) / lo) * 100 : Infinity;
  const status = diff > p.thresholds.blockPriceDiffPct ? "FAIL" : diff > p.thresholds.warnPriceDiffPct ? "WARNING" : "PASS";
  return mk({ id: "price.agreement", category: "price", status, rule: `Warn > ${p.thresholds.warnPriceDiffPct}%, fail > ${p.thresholds.blockPriceDiffPct}%`, explanation: `Max spread between sources is ${diff.toFixed(3)}%.`, observations: prices.map((o) => o.provider) }, now);
}

export function checkLiquidity(obs: Observation[], now: Date): Check {
  const l = obs.find((o) => o.kind === "liquidity");
  if (!l || l.value === null)
    return mk({ id: "liquidity.evidence", category: "liquidity", status: "UNKNOWN", rule: "Liquidity observation required", explanation: "Liquidity data unavailable. This is NOT treated as zero liquidity.", observations: [] }, now);
  const v = Number(l.value);
  return mk({ id: "liquidity.evidence", category: "liquidity", status: v > 0 ? "PASS" : "FAIL", rule: "Reported pool liquidity must be > 0", explanation: v > 0 ? "Pool liquidity reported. This does not guarantee any size can be executed." : "Source reports zero liquidity.", observations: [l.provider] }, now);
}

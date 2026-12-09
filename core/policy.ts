import type { Check, Decision, Policy } from "./types.ts";

// Deterministic: same checks + same policy => same decision. No AI involved.
export function decide(checks: Check[], p: Policy): { decision: Decision; reasons: string[] } {
  let blocked = false, insufficient = false, caution = false;
  const reasons: string[] = [];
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
  const decision: Decision = blocked ? "BLOCK" : insufficient ? "INSUFFICIENT_EVIDENCE" : caution ? "CAUTION" : "PASS";
  return { decision, reasons };
}

const base = { maxPriceAgeSec: 300, blockPriceAgeSec: 3600, warnPriceDiffPct: 0.5, blockPriceDiffPct: 2, maxMultiplierDriftPct: 0.0001 };
export const POLICIES: Record<string, Policy> = {
  wallet_display: { id: "wallet_display", version: 1, operation: "wallet_display", thresholds: { ...base, blockPriceAgeSec: 86400, blockPriceDiffPct: 5 },
    onFail: { identity: "BLOCK", multiplier: "BLOCK", price: "CAUTION", freshness: "CAUTION", liquidity: "IGNORE" },
    onUnknown: { identity: "INSUFFICIENT_EVIDENCE", multiplier: "INSUFFICIENT_EVIDENCE", price: "CAUTION", freshness: "CAUTION", liquidity: "IGNORE" } },
  collateral_valuation: { id: "collateral_valuation", version: 1, operation: "collateral_valuation", thresholds: base,
    onFail: { identity: "BLOCK", multiplier: "BLOCK", price: "BLOCK", freshness: "BLOCK", liquidity: "BLOCK" },
    onUnknown: { identity: "INSUFFICIENT_EVIDENCE", multiplier: "INSUFFICIENT_EVIDENCE", price: "INSUFFICIENT_EVIDENCE", freshness: "INSUFFICIENT_EVIDENCE", liquidity: "INSUFFICIENT_EVIDENCE" } },
};

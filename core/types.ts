export type CheckStatus = "PASS" | "WARNING" | "FAIL" | "UNKNOWN" | "NOT_APPLICABLE";
export type Decision = "PASS" | "CAUTION" | "BLOCK" | "INSUFFICIENT_EVIDENCE";
export type Operation = "wallet_display" | "portfolio_valuation" | "collateral_valuation" | "general_info";

export interface Observation {
  provider: string;
  kind: "price" | "multiplier" | "mint" | "liquidity" | "issuer";
  value: number | string | null;
  unit?: string;
  observedAt: string;
  retrievedAt: string;
  raw?: unknown;
}

export interface Check {
  id: string;
  category: "identity" | "multiplier" | "price" | "freshness" | "liquidity";
  status: CheckStatus;
  rule: string;
  explanation: string;
  observations: string[];
  timestamp: string;
}

export interface Policy {
  id: string;
  version: number;
  operation: Operation;
  thresholds: { maxPriceAgeSec: number; blockPriceAgeSec: number; warnPriceDiffPct: number; blockPriceDiffPct: number; maxMultiplierDriftPct: number };
  onFail: Record<Check["category"], "BLOCK" | "CAUTION" | "IGNORE">;
  onUnknown: Record<Check["category"], "INSUFFICIENT_EVIDENCE" | "CAUTION" | "IGNORE">;
}

export interface Asset {
  id: string; ticker: string; issuer: string; network: string;
  mint: string; registeredMultiplier: number | null; registeredMint: string | null;
}

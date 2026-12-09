import { canonicalize, sha256Hex } from "./canonical.ts";

export async function buildReceipt(body: Record<string, unknown>) {
  const receipt = { schemaVersion: "1.0", ...body };
  const hash = await sha256Hex(canonicalize(receipt));
  return { receipt, hash, hashAlgorithm: "SHA-256" };
}

// Integrity only: proves content unchanged since hashing, NOT that the data is true.
export async function verifyReceiptHash(receipt: unknown, expected: string) {
  return (await sha256Hex(canonicalize(receipt))) === expected;
}

import { canonicalize, sha256Hex } from "./_checks.js";

// Saves and loads receipts in Supabase (server-side only; the secret key never reaches the browser).
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function conn(env) {
  if (!env || !env.url || !env.key) return null;
  const headers = { apikey: env.key, "content-type": "application/json" };
  if (env.key.startsWith("eyJ")) headers.authorization = "Bearer " + env.key; // older style keys need this too
  return { base: env.url.replace(/\/+$/, "") + "/rest/v1/receipts", headers };
}

export async function saveReceipt(result, env, f = fetch) {
  const c = conn(env);
  if (!c) return { ok: false, reason: "database not configured" };
  try {
    const r = result.receipt;
    const res = await f(c.base, { method: "POST", headers: { ...c.headers, prefer: "return=minimal" },
      body: JSON.stringify({ id: r.receiptId, hash: result.hash, canonical_json: canonicalize(r), asset: r.asset.ticker, operation: r.operation, decision: r.decision }) });
    if (!res.ok) return { ok: false, reason: "database refused the save (HTTP " + res.status + ")" };
    return { ok: true };
  } catch (e) { return { ok: false, reason: "database unreachable" }; }
}

export async function loadReceipt(id, env, f = fetch) {
  if (!UUID.test(id || "")) throw Object.assign(new Error("That is not a valid receipt ID."), { code: "BAD_RECEIPT_ID", status: 400 });
  const c = conn(env);
  if (!c) throw Object.assign(new Error("Saved receipts are not enabled on this server."), { code: "STORE_DISABLED", status: 503 });
  let rows;
  try {
    const res = await f(`${c.base}?id=eq.${id}&select=hash,canonical_json,created_at`, { headers: c.headers });
    if (!res.ok) throw new Error("HTTP " + res.status);
    rows = await res.json();
  } catch (e) { throw Object.assign(new Error("The receipt store could not be reached."), { code: "STORE_ERROR", status: 502 }); }
  if (!Array.isArray(rows) || !rows.length) throw Object.assign(new Error("No receipt found with that ID."), { code: "RECEIPT_NOT_FOUND", status: 404 });
  const row = rows[0];
  const recomputed = await sha256Hex(row.canonical_json);
  return { receipt: JSON.parse(row.canonical_json), hash: row.hash, hashAlgorithm: "SHA-256", hashValid: recomputed === row.hash, savedAt: row.created_at };
    }

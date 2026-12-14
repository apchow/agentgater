import crypto from "node:crypto";
import { getDatabase } from "@netlify/database";

export default async (req) => {
  if (req.method !== "POST") {
    return Response.json({ error: "Method not allowed" }, { status: 405 });
  }

  let body;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const id = String(body.id || "").trim();
  const decision = String(body.decision || "").toUpperCase();
  const actor = String(body.actor || "operator@team").trim().slice(0, 60);
  const note = String(body.note || "").trim().slice(0, 240);

  if (!id || !["APPROVED", "DENIED"].includes(decision)) {
    return Response.json({ error: "Provide id and decision (APPROVED or DENIED)" }, { status: 400 });
  }

  const db = getDatabase();
  const existing = await db.sql`SELECT id, status FROM approval_requests WHERE id = ${id} LIMIT 1`;
  if (!existing.length) {
    return Response.json({ error: "Request not found" }, { status: 404 });
  }
  if (existing[0].status !== "PENDING") {
    return Response.json({ error: `Request already ${existing[0].status}` }, { status: 409 });
  }

  await db.sql`
    UPDATE approval_requests
    SET status = ${decision}, decided_by = ${actor}, reviewer_note = ${note}, decided_at = NOW()
    WHERE id = ${id}
  `;

  const lastRows = await db.sql`SELECT entry_hash FROM audit_log ORDER BY seq DESC LIMIT 1`;
  const prevHash = lastRows.length ? lastRows[0].entry_hash : "GENESIS_0000000000000000";
  const payloadHash = crypto.createHash("sha256").update(JSON.stringify({ id, decision, actor, note })).digest("hex");
  const entryHash = crypto
    .createHash("sha256")
    .update(`${prevHash}|${id}|${decision}|${payloadHash}`)
    .digest("hex");

  await db.sql`
    INSERT INTO audit_log (request_id, event_type, actor, payload_hash, prev_hash, entry_hash)
    VALUES (${id}, ${decision}, ${actor}, ${payloadHash}, ${prevHash}, ${entryHash})
  `;

  return Response.json({ ok: true, id, status: decision, decided_by: actor, entry_hash: entryHash });
};

export const config = {
  path: "/api/decide"
};

import crypto from "node:crypto";
import { getDatabase } from "@netlify/database";

export default async () => {
  try {
    const db = getDatabase();
    const rows = await db.sql`
      SELECT seq, request_id, event_type, actor, payload_hash, prev_hash, entry_hash, created_at
      FROM audit_log
      ORDER BY seq ASC
      LIMIT 200
    `;

    let verified = true;
    let brokenAt = null;
    let expectedPrev = "GENESIS_0000000000000000";

    for (const row of rows) {
      if (row.prev_hash !== expectedPrev) {
        verified = false;
        brokenAt = row.seq;
        break;
      }
      const recomputed = crypto
        .createHash("sha256")
        .update(`${row.prev_hash}|${row.request_id}|${row.event_type}|${row.payload_hash}`)
        .digest("hex");
      if (recomputed !== row.entry_hash) {
        verified = false;
        brokenAt = row.seq;
        break;
      }
      expectedPrev = row.entry_hash;
    }

    return Response.json({
      chain_verified: verified,
      broken_at: brokenAt,
      count: rows.length,
      entries: rows.reverse()
    });
  } catch (err) {
    return Response.json({ chain_verified: false, count: 0, entries: [], error: String(err) }, { status: 500 });
  }
};

export const config = {
  path: "/api/audit"
};

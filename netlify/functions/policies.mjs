import { getDatabase } from "@netlify/database";

export default async (req) => {
  const db = getDatabase();

  if (req.method === "GET") {
    const rules = await db.sql`SELECT * FROM policy_rules ORDER BY id ASC`;
    return Response.json({ rules });
  }

  if (req.method === "POST") {
    let body;
    try {
      body = await req.json();
    } catch {
      return Response.json({ error: "Invalid JSON" }, { status: 400 });
    }

    if (body.action === "create") {
      const pattern = String(body.tool_pattern || "").trim().slice(0, 80);
      const desc = String(body.description || "Require human approval").trim().slice(0, 160);
      if (!pattern) return Response.json({ error: "tool_pattern required" }, { status: 400 });
      await db.sql`
        INSERT INTO policy_rules (tool_pattern, description, require_approval)
        VALUES (${pattern}, ${desc}, TRUE)
        ON CONFLICT (tool_pattern) DO UPDATE SET description = EXCLUDED.description
      `;
      return Response.json({ ok: true });
    }

    const id = Number(body.id);
    const requireApproval = Boolean(body.require_approval);
    await db.sql`UPDATE policy_rules SET require_approval = ${requireApproval} WHERE id = ${id}`;
    return Response.json({ ok: true, id, require_approval: requireApproval });
  }

  return Response.json({ error: "Method not allowed" }, { status: 405 });
};

export const config = {
  path: "/api/policies"
};

import crypto from "node:crypto";
import { GoogleGenAI } from "@google/genai";
import { getDatabase } from "@netlify/database";

function heuristicRisk(toolName, args) {
  const s = `${toolName} ${JSON.stringify(args)}`.toLowerCase();
  if (s.includes("drop") || s.includes("delete") || s.includes("cascade") || s.includes("prod")) {
    return {
      risk_score: 95,
      risk_level: "CRITICAL",
      blast_radius: "Irreversible production data loss; cascading deletes cannot be rolled back without a snapshot restore."
    };
  }
  if (s.includes("refund") || s.includes("transfer") || s.includes("payment") || s.includes("payout")) {
    return {
      risk_score: 82,
      risk_level: "HIGH",
      blast_radius: "Direct financial outflow to an external account; verify order ID and duplicate-charge evidence before settling."
    };
  }
  if (s.includes("merge") || s.includes("email") || s.includes("send")) {
    return {
      risk_score: 64,
      risk_level: "MEDIUM",
      blast_radius: "External or main-branch side effect visible immediately to customers or production CI/CD."
    };
  }
  return {
    risk_score: 28,
    risk_level: "LOW",
    blast_radius: "Bounded operational change with reversible state and minimal downstream exposure."
  };
}

async function evaluateWithAIGateway(agentId, toolName, args) {
  const fallback = heuristicRisk(toolName, args);
  try {
    const ai = new GoogleGenAI({});
    const prompt = `You are an independent security risk reviewer for an AI Agent Approval Gate.
Analyze this proposed tool call and return STRICT JSON only (no markdown fences):
Agent: ${agentId}
Tool: ${toolName}
Arguments: ${JSON.stringify(args)}

JSON schema:
{
  "risk_score": integer 0-100,
  "risk_level": "LOW" | "MEDIUM" | "HIGH" | "CRITICAL",
  "blast_radius": "1 crisp, concrete sentence (max 160 chars) stating what breaks if this call is wrong."
}`;
    const res = await ai.models.generateContent({
      model: "gemini-2.5-flash",
      contents: prompt,
      config: { responseMimeType: "application/json" }
    });
    const parsed = JSON.parse(res.text?.trim() || "{}");
    if (typeof parsed.risk_score === "number" && parsed.blast_radius) {
      return {
        risk_score: Math.max(0, Math.min(100, Math.round(parsed.risk_score))),
        risk_level: String(parsed.risk_level || fallback.risk_level).toUpperCase(),
        blast_radius: String(parsed.blast_radius).slice(0, 220),
        ai_source: "netlify-ai-gateway"
      };
    }
  } catch (err) {
    console.warn("AI Gateway fallback:", err?.message || err);
  }
  return { ...fallback, ai_source: "deterministic-fallback" };
}

async function appendAudit(db, { requestId, eventType, actor, payload }) {
  const lastRows = await db.sql`SELECT entry_hash FROM audit_log ORDER BY seq DESC LIMIT 1`;
  const prevHash = lastRows.length ? lastRows[0].entry_hash : "GENESIS_0000000000000000";
  const payloadHash = crypto.createHash("sha256").update(JSON.stringify(payload)).digest("hex");
  const entryHash = crypto
    .createHash("sha256")
    .update(`${prevHash}|${requestId}|${eventType}|${payloadHash}`)
    .digest("hex");

  await db.sql`
    INSERT INTO audit_log (request_id, event_type, actor, payload_hash, prev_hash, entry_hash)
    VALUES (${requestId}, ${eventType}, ${actor}, ${payloadHash}, ${prevHash}, ${entryHash})
  `;
  return entryHash;
}

export default async (req) => {
  const db = getDatabase();

  if (req.method === "GET") {
    try {
      const rows = await db.sql`
        SELECT * FROM approval_requests
        ORDER BY
          CASE WHEN status = 'PENDING' THEN 0 ELSE 1 END,
          created_at DESC
        LIMIT 50
      `;
      return Response.json({ requests: rows });
    } catch (err) {
      return Response.json({ requests: [], error: String(err) }, { status: 500 });
    }
  }

  if (req.method === "POST") {
    let body;
    try {
      body = await req.json();
    } catch {
      return Response.json({ error: "Invalid JSON body" }, { status: 400 });
    }

    const agentId = String(body.agent_id || "autonomous-agent-01").trim().slice(0, 64);
    const toolName = String(body.tool_name || "").trim().slice(0, 80);
    if (!toolName) {
      return Response.json({ error: "tool_name is required" }, { status: 400 });
    }
    const args = body.arguments && typeof body.arguments === "object" ? body.arguments : {};
    const id = "req_" + crypto.randomBytes(4).toString("hex");

    const rules = await db.sql`
      SELECT require_approval FROM policy_rules WHERE tool_pattern = ${toolName} LIMIT 1
    `;
    const requiresApproval = rules.length ? Boolean(rules[0].require_approval) : true;
    const risk = await evaluateWithAIGateway(agentId, toolName, args);
    const status = requiresApproval ? "PENDING" : "AUTO_APPROVED";

    await db.sql`
      INSERT INTO approval_requests (id, agent_id, tool_name, arguments, status, risk_score, risk_level, blast_radius, ai_source)
      VALUES (
        ${id},
        ${agentId},
        ${toolName},
        ${JSON.stringify(args)}::jsonb,
        ${status},
        ${risk.risk_score},
        ${risk.risk_level},
        ${risk.blast_radius},
        ${risk.ai_source}
      )
    `;

    const entryHash = await appendAudit(db, {
      requestId: id,
      eventType: status === "PENDING" ? "PROPOSED" : "AUTO_APPROVED",
      actor: agentId,
      payload: { id, agentId, toolName, args, status, risk_score: risk.risk_score }
    });

    return Response.json({
      id,
      agent_id: agentId,
      tool_name: toolName,
      arguments: args,
      status,
      ...risk,
      entry_hash: entryHash
    }, { status: 201 });
  }

  return Response.json({ error: "Method not allowed" }, { status: 405 });
};

export const config = {
  path: "/api/requests"
};

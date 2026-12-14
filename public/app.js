const SIM_PAYLOADS = {
  refund: {
    agent_id: "support-agent-04",
    tool_name: "payments.refund",
    arguments: { order_id: "ORD-9921", customer: "sharma@example.com", amount_usd: 450, reason: "Duplicate charge claim" }
  },
  merge: {
    agent_id: "code-agent-02",
    tool_name: "github.merge_pr",
    arguments: { repo: "apchow/core-api", pr: 142, target: "main", files_changed: 18, tests_passed: true }
  },
  email: {
    agent_id: "outreach-agent-07",
    tool_name: "gmail.send_external",
    arguments: { to: "cfo@enterprise-client.com", subject: "Updated Q4 Pricing Proposal", attachments: ["pricing_v3.pdf"] }
  },
  drop: {
    agent_id: "db-migration-agent",
    tool_name: "db.drop_table",
    arguments: { environment: "production", table: "legacy_invoices", cascade: true }
  }
};

const state = {
  view: "inbox",
  filter: "ALL",
  requests: [],
  policies: [],
  audit: { chain_verified: true, entries: [] },
  selectedId: null
};

function fmtTime(iso) {
  if (!iso) return "just now";
  const d = new Date(iso);
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function switchView(view) {
  state.view = view;
  document.querySelectorAll(".nav-tab").forEach((b) => b.classList.toggle("active", b.dataset.view === view));
  ["inbox", "policies", "audit"].forEach((v) => {
    document.getElementById(`view-${v}`).classList.toggle("hidden", v !== view);
  });
}

function renderQueue() {
  const pendingCount = state.requests.filter((r) => r.status === "PENDING").length;
  document.getElementById("pendingCount").textContent = pendingCount;

  const filtered = state.requests.filter((r) => {
    if (state.filter === "PENDING") return r.status === "PENDING";
    if (state.filter === "DECIDED") return r.status !== "PENDING";
    return true;
  });

  const listEl = document.getElementById("queueList");
  if (!filtered.length) {
    listEl.innerHTML = `<div style="padding:20px; color:var(--muted); text-align:center;">No requests in this view.</div>`;
    return;
  }

  if (!state.selectedId || !filtered.some((r) => r.id === state.selectedId)) {
    state.selectedId = filtered[0].id;
  }

  listEl.innerHTML = filtered
    .map(
      (r) => `
      <div class="queue-item ${r.id === state.selectedId ? "selected" : ""}" data-id="${escapeHtml(r.id)}">
        <div class="qi-top">
          <span class="qi-tool">${escapeHtml(r.tool_name)}</span>
          <span class="badge risk-${escapeHtml(r.risk_level)}">${escapeHtml(r.risk_score)}</span>
        </div>
        <div class="qi-meta">
          <span>${escapeHtml(r.agent_id)}</span>
          <span class="st-${escapeHtml(r.status)}">${escapeHtml(r.status)} · ${fmtTime(r.created_at)}</span>
        </div>
      </div>`
    )
    .join("");

  listEl.querySelectorAll(".queue-item").forEach((el) => {
    el.onclick = () => {
      state.selectedId = el.dataset.id;
      renderQueue();
      renderInspector();
    };
  });
}

function renderInspector() {
  const pane = document.getElementById("inspectorPane");
  const req = state.requests.find((r) => r.id === state.selectedId);
  if (!req) {
    pane.innerHTML = `
      <div class="empty-state">
        <p class="empty-title">No request selected</p>
        <p class="empty-sub">Fire a simulated agent call to test Netlify AI Gateway risk scoring and the SHA-256 audit ledger.</p>
        <button class="btn btn-secondary" id="emptySimBtn">+ Simulate Agent Call</button>
      </div>`;
    document.getElementById("emptySimBtn").onclick = openSimModal;
    return;
  }

  const riskClass = req.risk_level === "LOW" ? "low" : req.risk_level === "MEDIUM" ? "medium" : "";
  const isPending = req.status === "PENDING";

  pane.innerHTML = `
    <div class="insp-header">
      <div>
        <h2 class="insp-tool">${escapeHtml(req.tool_name)}</h2>
        <div class="insp-id">${escapeHtml(req.id)} · agent: ${escapeHtml(req.agent_id)} · ${fmtTime(req.created_at)}</div>
      </div>
      <span class="badge risk-${escapeHtml(req.risk_level)}">${escapeHtml(req.risk_level)} · ${escapeHtml(req.risk_score)}/100</span>
    </div>

    <div class="section-block">
      <p class="section-label">Blast Radius Analysis (${escapeHtml(req.ai_source || "netlify-ai-gateway")})</p>
      <div class="blast-card ${riskClass}">
        <p class="blast-text">${escapeHtml(req.blast_radius)}</p>
        <span class="blast-sub">Independent reviewer verdict · Policy gate enforced</span>
      </div>
    </div>

    <div class="section-block">
      <p class="section-label">Intercepted Arguments</p>
      <pre class="json-pre">${escapeHtml(JSON.stringify(req.arguments, null, 2))}</pre>
    </div>

    <div class="decision-box">
      ${
        isPending
          ? `
            <input id="reviewerNote" class="note-input" type="text" placeholder="Optional audit note (logged to SHA-256 chain)..." maxlength="200" />
            <div class="decision-actions">
              <button class="btn btn-approve" id="approveBtn">Approve Execution</button>
              <button class="btn btn-deny" id="denyBtn">Deny Call</button>
              <span class="kbd-hint">Shortcuts: A = Approve · D = Deny</span>
            </div>`
          : `
            <div class="insp-id">
              Resolved as <strong class="st-${escapeHtml(req.status)}">${escapeHtml(req.status)}</strong>
              ${req.decided_by ? `by <strong>${escapeHtml(req.decided_by)}</strong>` : ""}
              ${req.reviewer_note ? `— "${escapeHtml(req.reviewer_note)}"` : ""}
            </div>`
      }
    </div>
  `;

  if (isPending) {
    document.getElementById("approveBtn").onclick = () => submitDecision(req.id, "APPROVED");
    document.getElementById("denyBtn").onclick = () => submitDecision(req.id, "DENIED");
  }
}

async function submitDecision(id, decision) {
  const noteEl = document.getElementById("reviewerNote");
  const note = noteEl ? noteEl.value : "";
  const approveBtn = document.getElementById("approveBtn");
  const denyBtn = document.getElementById("denyBtn");
  if (approveBtn) approveBtn.disabled = true;
  if (denyBtn) denyBtn.disabled = true;

  await fetch("/api/decide", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id, decision, actor: "operator@team", note })
  });
  await loadAll();
}

function renderPolicies() {
  const tbody = document.getElementById("policyTableBody");
  tbody.innerHTML = state.policies
    .map(
      (p) => `
      <tr>
        <td style="font-family:var(--font-mono); font-weight:600;">${escapeHtml(p.tool_pattern)}</td>
        <td style="color:var(--muted);">${escapeHtml(p.description)}</td>
        <td style="text-align:right;">
          <label class="toggle-label">
            <input type="checkbox" ${p.require_approval ? "checked" : ""} data-rule-id="${p.id}" />
            <span>${p.require_approval ? "GATE" : "AUTO"}</span>
          </label>
        </td>
      </tr>`
    )
    .join("");

  tbody.querySelectorAll("input[data-rule-id]").forEach((cb) => {
    cb.onchange = async () => {
      await fetch("/api/policies", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: Number(cb.dataset.ruleId), require_approval: cb.checked })
      });
      loadAll();
    };
  });
}

function renderAudit() {
  const verified = state.audit.chain_verified;
  const count = state.audit.entries.length;
  document.getElementById("chainDot").className = `status-dot ${verified ? "ok" : "err"}`;
  document.getElementById("chainLabel").textContent = verified ? `SHA-256 Verified (${count})` : "Chain Tampered";

  const tbody = document.getElementById("auditTableBody");
  if (!count) {
    tbody.innerHTML = `<tr><td colspan="6" style="text-align:center; color:var(--muted); padding:24px;">No audit events recorded yet.</td></tr>`;
    return;
  }
  tbody.innerHTML = state.audit.entries
    .map(
      (e) => `
      <tr>
        <td>#${e.seq}</td>
        <td class="st-${escapeHtml(e.event_type)}">${escapeHtml(e.event_type)}</td>
        <td>${escapeHtml(e.request_id)}</td>
        <td>${escapeHtml(e.actor)}</td>
        <td style="color:var(--muted);">${escapeHtml(e.entry_hash.slice(0, 32))}…</td>
        <td style="text-align:right; color:var(--muted);">${fmtTime(e.created_at)}</td>
      </tr>`
    )
    .join("");
}

async function loadAll() {
  try {
    const [reqRes, polRes, audRes] = await Promise.all([
      fetch("/api/requests"),
      fetch("/api/policies"),
      fetch("/api/audit")
    ]);
    const reqData = await reqRes.json();
    const polData = await polRes.json();
    const audData = await audRes.json();

    state.requests = reqData.requests || [];
    state.policies = polData.rules || [];
    state.audit = { chain_verified: Boolean(audData.chain_verified), entries: audData.entries || [] };

    renderQueue();
    renderInspector();
    renderPolicies();
    renderAudit();
  } catch (err) {
    console.error("Failed to load state:", err);
  }
}

function openSimModal() {
  document.getElementById("simStatus").textContent = "";
  document.getElementById("simModal").classList.remove("hidden");
}
function closeSimModal() {
  document.getElementById("simModal").classList.add("hidden");
}

// Event Wiring
document.querySelectorAll(".nav-tab").forEach((b) => (b.onclick = () => switchView(b.dataset.view)));
document.getElementById("chainStatusBtn").onclick = () => switchView("audit");
document.getElementById("openSimBtn").onclick = openSimModal;
document.getElementById("closeSimBtn").onclick = closeSimModal;
document.getElementById("simModal").onclick = (e) => { if (e.target.id === "simModal") closeSimModal(); };
document.getElementById("refreshBtn").onclick = loadAll;

document.getElementById("themeToggle").onclick = () => {
  const html = document.documentElement;
  html.dataset.theme = html.dataset.theme === "dark" ? "light" : "dark";
};

document.querySelectorAll(".filter-btn").forEach((btn) => {
  btn.onclick = () => {
    state.filter = btn.dataset.filter;
    document.querySelectorAll(".filter-btn").forEach((b) => b.classList.toggle("active", b === btn));
    renderQueue();
    renderInspector();
  };
});

document.querySelectorAll(".preset-card").forEach((card) => {
  card.onclick = async () => {
    const statusEl = document.getElementById("simStatus");
    statusEl.textContent = `Intercepting ${card.dataset.sim} & scoring via Netlify AI Gateway...`;
    const res = await fetch("/api/requests", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(SIM_PAYLOADS[card.dataset.sim])
    });
    const created = await res.json();
    state.selectedId = created.id;
    closeSimModal();
    switchView("inbox");
    await loadAll();
  };
});

document.getElementById("addPolicyForm").onsubmit = async (e) => {
  e.preventDefault();
  const pattern = document.getElementById("newToolPattern").value.trim();
  const desc = document.getElementById("newToolDesc").value.trim();
  if (!pattern) return;
  await fetch("/api/policies", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "create", tool_pattern: pattern, description: desc })
  });
  e.target.reset();
  loadAll();
};

document.getElementById("exportAuditBtn").onclick = () => {
  const blob = new Blob([JSON.stringify(state.audit, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "approval-gate-audit-chain.json";
  a.click();
  URL.revokeObjectURL(url);
};

// Keyboard shortcuts (A = Approve, D = Deny, Esc = Close modal)
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") closeSimModal();
  if (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA") return;
  if (state.view !== "inbox") return;
  const req = state.requests.find((r) => r.id === state.selectedId);
  if (!req || req.status !== "PENDING") return;
  if (e.key.toLowerCase() === "a") submitDecision(req.id, "APPROVED");
  if (e.key.toLowerCase() === "d") submitDecision(req.id, "DENIED");
});

loadAll();

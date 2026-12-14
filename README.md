# Approval Gate — AI Agent Execution Control

Built for **Netlify Unwrapped Week 2 (Work tools)**.

## What It Does
Intercepts high-consequence AI agent tool calls (`payments.refund`, `github.merge_pr`, `gmail.send_external`, `db.drop_table`) before execution, scores blast radius via **Netlify AI Gateway**, and records every human decision in a tamper-evident **SHA-256 hash-chained ledger** in **Netlify Database**.

## Deploy to Netlify
```bash
npm install
npx netlify@latest init
npx netlify@latest deploy --prod
```

# `@oriancy/us-tax-2026` — 2026 U.S. Tax Engine CLI & MCP Server

[![Glama MCP Server](https://glama.ai/mcp/servers/@oriancy/us-tax-2026/badge)](https://glama.ai/mcp/servers/@oriancy/us-tax-2026)

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Zero Dependencies](https://img.shields.io/badge/dependencies-0-brightgreen.svg)](package.json)

[![Indexed on TensorBlock MCP Index](https://mcp-index.tensorblock.co/v1/servers/github-oriancy-us-tax-2026-62fe152e/badge.svg)](https://www.tensorblock.co/mcp/servers/github-oriancy-us-tax-2026-62fe152e)

**100% offline, zero-dependency, primary-source 2026 U.S. tax calculator CLI & local stdio MCP server** for Claude Desktop, Cursor, Windsurf, and terminal workflows.

Built from the deterministic JavaScript engine powering **[Ledger & Law](https://ledgerandlaw.oriancy.com/)**.

> **Educational modeling only** — not personalized tax, legal, or investment advice. Consult a licensed CPA or Enrolled Agent for your return.

---

## Why an offline MCP / CLI for 2026 U.S. taxes?

General-purpose LLMs routinely hallucinate outdated 2024–2025 limits (quoting the expired $10,000 SALT cap, $69K §415(c), $168.6K OASDI cap, or single-rate mileage). `@oriancy/us-tax-2026` runs exact **2026 statutory parameters locally with zero network egress**:

- **Pub. L. 119-21 (OBBBA) §70120 SALT Cliff:** `$40,400` cap (`$20,200` MFS), `30%` MAGI phase-down from `$505,000` to `$606,333` (`$10,000` floor), up to **45.5% effective marginal federal rate**.
- **IRS Rev. Proc. 2025-32 & Permanent 20% QBI §199A:** `$184,500` Social Security OASDI wage cap, `92.35%` Schedule SE factor, §199A(c)(4)(A) W-2 salary haircut, SSTB phase-outs (`$201,750` / `$403,500`), and **CA (1.5% / $800 min), IL (1.5% PPRT), NYC (8.85% GCT)** state entity surtaxes.
- **Form 1040-ES Safe Harbor & Jan 15 Penalty (IR-2026-144):** IRC §6654 `100% / 110% / 90%` rules and **8% Q1 2027 IRS underpayment rate**.
- **IRS Notice 2025-67 & SECURE 2.0 §603 Mega Backdoor Roth:** `$72,000` §415(c) ceiling, `$24,500` §402(g) deferral, `$8,000` (50+) and `$11,250` (60–63) super catch-ups.
- **2026 Split-Year IRS Standard Mileage:** `72.5¢/mile` H1 (Notice 2026-10) + `76.0¢/mile` H2 (Announcement 2026-11).

---

## Quick Start (CLI)

```bash
# 2026 SALT Cliff ($560K MAGI, $45K SALT paid, MFJ) -> 45.5% effective marginal rate
npx -y @oriancy/us-tax-2026 salt --magi 560000 --salt 45000 --other 18000 --status mfj

# 2026 S-Corp vs. Sole Proprietor ($150K profit, $80K W-2 salary, California)
npx -y @oriancy/us-tax-2026 scorp --profit 150000 --salary 80000 --state ca

# 2026 1099 Form 1040-ES Quarterly Safe Harbor
npx -y @oriancy/us-tax-2026 safeharbor --profit 185000 --prior-tax 42000 --prior-agi 175000

# 2026 Mega Backdoor Roth Space ($72,000 §415(c) cap)
npx -y @oriancy/us-tax-2026 roth --age 38 --salary 220000 --deferral 24500 --match 10000

# 2026 Split-Year Business Mileage (72.5c H1 / 76.0c H2)
npx -y @oriancy/us-tax-2026 mileage --h1 6000 --h2 6000 --rate 0.24
```

## Quick Start (MCP Server — Claude Desktop / Cursor / Windsurf)

Add to your `mcp.json` or `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "us-tax-2026": {
      "command": "npx",
      "args": ["-y", "@oriancy/us-tax-2026", "--mcp"]
    }
  }
}
```

### Exposed MCP Tools (100% Local, Zero Egress)

| Tool | Statutory Basis |
|---|---|
| `us_tax_2026_salt_cliff` | Pub. L. 119-21 §70120 · IRC §164(b)(6)–(7) |
| `us_tax_2026_scorp_vs_llc` | IRS Rev. Proc. 2025-32 · IRC §199A · CA/IL/NYC |
| `us_tax_2026_1099_safe_harbor` | Form 1040-ES · IRC §6654 · IRS IR-2026-144 (8%) |
| `us_tax_2026_mega_backdoor_roth` | IRS Notice 2025-67 · IRC §415(c) · SECURE 2.0 §603 |
| `us_tax_2026_split_mileage` | IRS Notice 2026-10 (72.5¢) · Ann. 2026-11 (76.0¢) |

---

## Companion Apps & Workbooks (Ledger & Law)

- **Free Interactive Web Calculators (all 51 states, 100% client-side):** [ledgerandlaw.oriancy.com](https://ledgerandlaw.oriancy.com/)
- **Native Offline iPhone App (v1.2 · WidgetKit 1040-ES countdown & CPA PDF export):** [1099 Tax 2026: Ledger & Law on the App Store](https://ledgerandlaw.oriancy.com/ios-app.html) *(Tax Season code `TAX2026` unlocks Lifetime Pro at $39.99 vs. $69.99)*
- **5 Unlocked 2026 Excel Workbooks + 5 CPA Working Memos ($39 one-time):** [2026 Tax Pack](https://ledgerandlaw.oriancy.com/tax-pack-2026.html)
- **Free 2026–2027 IRS Form 1040-ES Deadlines Calendar (`.ics`):** [Download .ics](https://ledgerandlaw.oriancy.com/irs-1040es-deadlines-2026-2027.ics)
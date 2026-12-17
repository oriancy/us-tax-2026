#!/usr/bin/env node
/**
 * @oriancy/us-tax-2026 — Deterministic 2026 U.S. Tax Engine CLI & stdio MCP Server
 * Zero dependencies · Zero network egress · Primary-source IRS / OBBBA 2026 rules.
 * Educational modeling only — not personalized tax, legal, or investment advice.
 */

import fs from 'node:fs';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import {
  calculateJan15Penalty2026,
  calculateMegaBackdoorRoth,
  calculateMileageDeduction2026,
  calculateSaltCliff,
  comparePayroll,
  computeSafeHarbor2026,
} from '../src/calculators.mjs';

const VERSION = '1.0.3';
const DISCLAIMER = 'Educational estimate only (Pub. L. 119-21 / IRS Rev. Proc. 2025-32 / Notice 2025-67 / IR-2026-144). Not tax, legal, or investment advice.';
const LINKS = {
  web: 'https://ledgerandlaw.oriancy.com/',
  iosApp: 'https://ledgerandlaw.oriancy.com/ios-app.html',
  taxPack: 'https://ledgerandlaw.oriancy.com/tax-pack-2026.html',
};

export const MCP_TOOLS = [
  {
    name: 'us_tax_2026_salt_cliff',
    description: 'Calculate 2026 OBBBA ($40,400 base cap / $20,200 MFS) SALT deduction phase-down cliff ($505K-$606,333 MAGI, 30% slope, up to 45.5% effective marginal rate) under Pub. L. 119-21 §70120.',
    inputSchema: {
      type: 'object',
      properties: {
        magi: { type: 'number', description: '2026 Modified Adjusted Gross Income (USD)' },
        saltPaid: { type: 'number', description: 'State and local taxes paid (USD)' },
        otherItemized: { type: 'number', description: 'Other itemized deductions e.g. mortgage/charity (USD)', default: 0 },
        status: { type: 'string', enum: ['mfj', 'single', 'hoh', 'mfs'], default: 'mfj' },
        spouseItemizes: { type: 'boolean', description: 'For MFS only: whether spouse itemizes (IRC §63(c)(6)(A))', default: false },
      },
      required: ['magi', 'saltPaid'],
    },
  },
  {
    name: 'us_tax_2026_scorp_vs_llc',
    description: 'Compare 2026 Sole Proprietor / Single-Member LLC vs. S-Corp net annual tax after $184,500 FICA cap, permanent 20% QBI §199A(c)(4)(A) salary haircut, FUTA, CPA fees, and CA/IL/NYC state entity taxes.',
    inputSchema: {
      type: 'object',
      properties: {
        profit: { type: 'number', description: 'Annual net business profit before owner salary (USD)' },
        salary: { type: 'number', description: 'Reasonable W-2 owner salary (USD)' },
        fees: { type: 'number', description: 'Annual added payroll + Form 1120-S CPA fees (USD)', default: 3500 },
        threshold: { type: 'number', description: 'Additional Medicare threshold: 200000 Single, 250000 MFJ, 125000 MFS', default: 200000 },
        state: { type: 'string', enum: ['none', 'ca', 'il', 'nyc'], default: 'none' },
        isSSTB: { type: 'boolean', description: 'Specified Service Trade or Business under IRC §199A', default: false },
      },
      required: ['profit', 'salary'],
    },
  },
  {
    name: 'us_tax_2026_1099_safe_harbor',
    description: 'Compute 2026 1099 Form 1040-ES quarterly safe harbor payments (IRC §6654 100%/110%/90%), 92.35% Schedule SE, $184,500 OASDI cap, and Q4 Jan 15 8% IRS penalty (IR-2026-144).',
    inputSchema: {
      type: 'object',
      properties: {
        netSelfEmploymentIncome: { type: 'number', description: 'Projected 2026 net 1099 profit (USD)' },
        otherW2Wages: { type: 'number', default: 0 },
        priorYearAGI: { type: 'number', description: '2025 Form 1040 AGI (USD)', default: 0 },
        priorYearTotalTax: { type: 'number', description: '2025 Form 1040 Line 24 total tax (USD)', default: 0 },
        annualWithholding: { type: 'number', default: 0 },
        q1Paid: { type: 'number', default: 0 },
        q2Paid: { type: 'number', default: 0 },
        q3Paid: { type: 'number', default: 0 },
        filingStatus: { type: 'string', enum: ['single', 'mfj', 'hoh', 'mfs'], default: 'single' },
        applyQbiDeduction: { type: 'boolean', default: true },
        isSSTB: { type: 'boolean', default: false },
      },
      required: ['netSelfEmploymentIncome'],
    },
  },
  {
    name: 'us_tax_2026_mega_backdoor_roth',
    description: 'Calculate 2026 after-tax Mega Backdoor Roth space under IRC §415(c) ($72,000 cap, $24,500 deferral, $8,000 age 50+ / $11,250 age 60-63 super catch-up, SECURE 2.0 §603 mandatory Roth catch-up > $150K FICA).',
    inputSchema: {
      type: 'object',
      properties: {
        age: { type: 'number', description: 'Taxpayer age at year-end 2026' },
        salary: { type: 'number', description: 'W-2 compensation (USD)' },
        employeeDeferral: { type: 'number', description: 'Pre-tax + Roth 401(k) employee deferral (USD)' },
        employerMatch: { type: 'number', default: 0 },
        annualReturn: { type: 'number', default: 7 },
      },
      required: ['age', 'salary', 'employeeDeferral'],
    },
  },
  {
    name: 'us_tax_2026_split_mileage',
    description: 'Calculate 2026 IRS split-year business mileage deduction: 72.5 cents/mile H1 (Jan-Jun, Notice 2026-10) and 76.0 cents/mile H2 (Jul-Dec, Announcement 2026-11).',
    inputSchema: {
      type: 'object',
      properties: {
        h1Miles: { type: 'number', description: 'Business miles driven Jan 1 - Jun 30, 2026', default: 0 },
        h2Miles: { type: 'number', description: 'Business miles driven Jul 1 - Dec 31, 2026', default: 0 },
        marginalRate: { type: 'number', description: 'Federal marginal income tax rate as decimal (e.g. 0.24)', default: 0.24 },
        entityType: { type: 'string', enum: ['schedule-c', 'scorp'], default: 'schedule-c' },
      },
    },
  },
];

export function invokeTool(name, args = {}) {
  switch (name) {
    case 'us_tax_2026_salt_cliff':
      return { ...calculateSaltCliff(args), disclaimer: DISCLAIMER, references: LINKS };
    case 'us_tax_2026_scorp_vs_llc':
      return { ...comparePayroll(args), disclaimer: DISCLAIMER, references: LINKS };
    case 'us_tax_2026_1099_safe_harbor': {
      const hasQuarterly = args.q1Paid !== undefined || args.q2Paid !== undefined || args.q3Paid !== undefined;
      const result = hasQuarterly ? calculateJan15Penalty2026(args) : computeSafeHarbor2026(args);
      return { ...result, disclaimer: DISCLAIMER, references: LINKS };
    }
    case 'us_tax_2026_mega_backdoor_roth':
      return { ...calculateMegaBackdoorRoth(args), disclaimer: DISCLAIMER, references: LINKS };
    case 'us_tax_2026_split_mileage':
      return { ...calculateMileageDeduction2026(args), disclaimer: DISCLAIMER, references: LINKS };
    default:
      throw new Error(`Unknown tool: ${name}`);
  }
}

export function handleMcpMessage(msg) {
  if (!msg || typeof msg !== 'object') return null;
  const { id, method, params } = msg;
  if (method === 'notifications/initialized') return null;

  if (method === 'initialize') {
    return {
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion: '2024-11-05',
        capabilities: { tools: {} },
        serverInfo: { name: 'us-tax-2026', version: VERSION },
        instructions: 'Deterministic 2026 U.S. Federal Tax Engine (100% offline, read-only, zero telemetry, OBBBA 2026 brackets/SALT/QBI/Solo 401k/1099/mileage). Use the narrowest matching calculator tool; all tools are pure read-only JSON computations with no external side effects.',
      },
    };
  }
  if (method === 'tools/list') {
    return { jsonrpc: '2.0', id, result: { tools: MCP_TOOLS.map((t) => ({ annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }, ...t })) } };
  }
  if (method === 'tools/call') {
    try {
      const data = invokeTool(params?.name, params?.arguments || {});
      return {
        jsonrpc: '2.0',
        id,
        result: { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] },
      };
    } catch (err) {
      return {
        jsonrpc: '2.0',
        id,
        result: { isError: true, content: [{ type: 'text', text: String(err.message || err) }] },
      };
    }
  }
  return {
    jsonrpc: '2.0',
    id,
    error: { code: -32601, message: `Method not found: ${method}` },
  };
}

function startMcpServer() {
  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  rl.on('line', (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    try {
      const resp = handleMcpMessage(JSON.parse(trimmed));
      if (resp) process.stdout.write(`${JSON.stringify(resp)}\n`);
    } catch (err) {
      process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: err.message } })}\n`);
    }
  });
}

function parseFlags(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const k = a.slice(2);
      const next = argv[i + 1];
      if (!next || next.startsWith('--')) {
        out[k] = true;
      } else {
        out[k] = next;
        i++;
      }
    }
  }
  return out;
}

function num(v, fallback) {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

export function runCli(argv = process.argv.slice(2)) {
  if (argv.includes('--mcp')) {
    startMcpServer();
    return null;
  }
  const cmd = argv[0];
  const f = parseFlags(argv.slice(1));

  if (!cmd || cmd === '--help' || cmd === '-h') {
    console.log(`us-tax-2026 v${VERSION} — Deterministic 2026 U.S. Tax Engine (CLI + MCP Server)
Usage:
  us-tax-2026 --mcp                                        Start stdio MCP server for Claude/Cursor
  us-tax-2026 salt --magi 560000 --salt 45000 [--other 18000] [--status mfj|single|hoh|mfs]
  us-tax-2026 scorp --profit 150000 --salary 80000 [--fees 3500] [--state none|ca|il|nyc] [--sstb]
  us-tax-2026 safeharbor --profit 185000 [--prior-tax 42000] [--prior-agi 175000] [--status single|mfj]
  us-tax-2026 roth --age 38 --salary 220000 --deferral 24500 [--match 10000]
  us-tax-2026 mileage --h1 6000 --h2 6000 [--rate 0.24]

Interactive Web & iOS v1.2 App: https://ledgerandlaw.oriancy.com/`);
    return null;
  }

  let res;
  if (cmd === 'salt') {
    res = invokeTool('us_tax_2026_salt_cliff', {
      magi: num(f.magi, 560000),
      saltPaid: num(f.salt, 45000),
      otherItemized: num(f.other, 18000),
      status: f.status || 'mfj',
      spouseItemizes: Boolean(f['spouse-itemizes']),
    });
  } else if (cmd === 'scorp') {
    res = invokeTool('us_tax_2026_scorp_vs_llc', {
      profit: num(f.profit, 150000),
      salary: num(f.salary, 80000),
      fees: num(f.fees, 3500),
      threshold: num(f.threshold, 200000),
      state: f.state || 'none',
      isSSTB: Boolean(f.sstb),
    });
  } else if (cmd === 'safeharbor') {
    res = invokeTool('us_tax_2026_1099_safe_harbor', {
      netSelfEmploymentIncome: num(f.profit, 185000),
      otherW2Wages: num(f.w2, 0),
      priorYearAGI: num(f['prior-agi'], 175000),
      priorYearTotalTax: num(f['prior-tax'], 42000),
      annualWithholding: num(f.withheld, 0),
      filingStatus: f.status || 'single',
      isSSTB: Boolean(f.sstb),
    });
  } else if (cmd === 'roth') {
    res = invokeTool('us_tax_2026_mega_backdoor_roth', {
      age: num(f.age, 38),
      salary: num(f.salary, 220000),
      employeeDeferral: num(f.deferral, 24500),
      employerMatch: num(f.match, 10000),
      annualReturn: num(f.return, 7),
    });
  } else if (cmd === 'mileage') {
    res = invokeTool('us_tax_2026_split_mileage', {
      h1Miles: num(f.h1, 6000),
      h2Miles: num(f.h2, 6000),
      marginalRate: num(f.rate, 0.24),
      entityType: f.entity || 'schedule-c',
    });
  } else {
    throw new Error(`Unknown command: ${cmd}. Run with --help.`);
  }

  console.log(JSON.stringify(res, null, 2));
  return res;
}

const isDirectRun = process.argv[1] && (() => {
  try {
    return fs.realpathSync(fileURLToPath(import.meta.url)) === fs.realpathSync(process.argv[1]);
  } catch {
    return import.meta.url === `file://${process.argv[1]}`;
  }
})();
if (isDirectRun) {
  runCli();
}

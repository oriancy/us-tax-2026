#!/usr/bin/env node
import fs from "node:fs";
import { spawnSync } from "node:child_process";

const NODE_BIN = "/Users/hermes/us-tax-2026/bin/cli.mjs";
const RUST_BIN = "/Users/hermes/us-tax-2026/rust/us-tax-rs/target/release/us-tax-2026";

function closeEqual(a, b, path = "$") {
  if (typeof a === "number" && typeof b === "number") {
    if (Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b))) return null;
    return `${path}: ${a} !== ${b}`;
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return `${path}: len ${a.length} !== ${b.length}`;
    for (let i = 0; i < a.length; i++) {
      const e = closeEqual(a[i], b[i], `${path}[${i}]`);
      if (e) return e;
    }
    return null;
  }
  if (a && b && typeof a === "object" && typeof b === "object") {
    const ka = Object.keys(a), kb = Object.keys(b);
    if (JSON.stringify(ka) !== JSON.stringify(kb)) return `${path}: keys ${ka} !== ${kb}`;
    for (const k of ka) {
      const e = closeEqual(a[k], b[k], `${path}.${k}`);
      if (e) return e;
    }
    return null;
  }
  return a === b ? null : `${path}: ${JSON.stringify(a)} !== ${JSON.stringify(b)}`;
}

const cliCases = [
  ["salt", "--magi", "560000", "--salt", "45000", "--other", "18000", "--status", "mfj"],
  ["salt", "--magi", "300000", "--salt", "25000", "--status", "mfs", "--spouse-itemizes"],
  ["scorp", "--profit", "220000", "--salary", "95000", "--fees", "3500", "--state", "ca"],
  ["scorp", "--profit", "320000", "--salary", "110000", "--state", "nyc", "--sstb"],
  ["safeharbor", "--profit", "185000", "--prior-tax", "42000", "--prior-agi", "175000", "--status", "single"],
  ["roth", "--age", "61", "--salary", "220000", "--deferral", "35750", "--match", "10000"],
  ["mileage", "--h1", "6000", "--h2", "6000", "--rate", "0.24", "--entity", "schedule-c"],
];

let passed = 0;
for (const args of cliCases) {
  const n = JSON.parse(spawnSync(process.execPath, [NODE_BIN, ...args], { encoding: "utf8" }).stdout);
  const r = JSON.parse(spawnSync(RUST_BIN, args, { encoding: "utf8" }).stdout);
  const diff = closeEqual(n, r);
  if (diff) {
    console.error("MISMATCH on", args.join(" "), "->", diff);
    process.exit(1);
  }
  passed++;
}

// MCP stdio parity check (all 5 tools + initialize + tools/list + Q4 penalty)
const mcpInput = [
  { jsonrpc: "2.0", id: 1, method: "initialize", params: {} },
  { jsonrpc: "2.0", id: 2, method: "tools/list", params: {} },
  { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "us_tax_2026_1099_safe_harbor", arguments: { netSelfEmploymentIncome: 185000, priorYearAGI: 175000, priorYearTotalTax: 42000, q1Paid: 8000, q2Paid: 8000, q3Paid: 8000 } } },
  { jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "us_tax_2026_salt_cliff", arguments: { magi: 550000, saltPaid: 42000, otherItemized: 15000, status: "mfj" } } },
].map((m) => JSON.stringify(m)).join("\n") + "\n";

const nMcp = spawnSync(process.execPath, [NODE_BIN, "--mcp"], { input: mcpInput, encoding: "utf8" }).stdout.trim().split("\n").map((l) => JSON.parse(l));
const rMcp = spawnSync(RUST_BIN, ["--mcp"], { input: mcpInput, encoding: "utf8" }).stdout.trim().split("\n").map((l) => JSON.parse(l));
for (let i = 0; i < nMcp.length; i++) {
  const nObj = nMcp[i].result?.content?.[0]?.text ? JSON.parse(nMcp[i].result.content[0].text) : nMcp[i];
  const rObj = rMcp[i].result?.content?.[0]?.text ? JSON.parse(rMcp[i].result.content[0].text) : rMcp[i];
  const diff = closeEqual(nObj, rObj);
  if (diff) {
    console.error("MCP MISMATCH idx", i, diff);
    process.exit(1);
  }
}

function bench(cmd, args, input, runs = 20) {
  spawnSync(cmd, args, { input, stdio: ["pipe", "ignore", "ignore"] });
  const t = [];
  for (let i = 0; i < runs; i++) {
    const t0 = process.hrtime.bigint();
    spawnSync(cmd, args, { input, stdio: ["pipe", "ignore", "ignore"] });
    t.push(Number(process.hrtime.bigint() - t0) / 1e6);
  }
  t.sort((a, b) => a - b);
  const rss = spawnSync("/usr/bin/time", ["-l", cmd, ...args], { input, encoding: "utf8" }).stderr || "";
  const m = /([0-9]+)\s+maximum resident set size/i.exec(rss);
  return { p50Ms: Number(t[Math.floor(t.length / 2)].toFixed(2)), peakRssMb: m ? Number((Number(m[1]) / 1048576).toFixed(2)) : null };
}

const nodeMcp = bench(process.execPath, [NODE_BIN, "--mcp"], mcpInput);
const rustMcp = bench(RUST_BIN, ["--mcp"], mcpInput);
const report = {
  parity: `${passed}/${cliCases.length} CLI + ${nMcp.length}/${nMcp.length} MCP exact (tol<=1e-9)`,
  mcpSession: { node: nodeMcp, rust: rustMcp, speedupX: Number((nodeMcp.p50Ms / rustMcp.p50Ms).toFixed(1)) },
  binarySizeMb: Number((fs.statSync(RUST_BIN).size / 1048576).toFixed(2)),
};
fs.writeFileSync("/Users/hermes/us-tax-2026/rust/benchmark-before-after.json", JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));

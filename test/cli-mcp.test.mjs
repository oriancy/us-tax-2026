import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { MCP_TOOLS, handleMcpMessage, invokeTool } from '../bin/cli.mjs';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('MCP protocol initialize + tools/list exposes 5 deterministic 2026 US tax tools', () => {
  const init = handleMcpMessage({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} });
  assert.equal(init.result.serverInfo.name, 'us-tax-2026');

  const list = handleMcpMessage({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
  assert.equal(list.result.tools.length, 5);
  assert.equal(MCP_TOOLS.length, 5);
});

test('us_tax_2026_salt_cliff matches 2026 OBBBA $560K MFJ 45.5% effective marginal rate', () => {
  const res = invokeTool('us_tax_2026_salt_cliff', { magi: 560000, saltPaid: 45000, otherItemized: 18000, status: 'mfj' });
  assert.equal(res.effectiveSaltCap, 23900);
  assert.equal(Math.round(res.effectiveMarginalRate * 1000) / 10, 45.5);
});

test('us_tax_2026_scorp_vs_llc matches $150K/$80K TX (+$2,307) and NYC (-$2,008)', () => {
  const tx = invokeTool('us_tax_2026_scorp_vs_llc', { profit: 150000, salary: 80000, fees: 3500, state: 'none' });
  assert.equal(Math.round(tx.netSavings), 2307);

  const nyc = invokeTool('us_tax_2026_scorp_vs_llc', { profit: 150000, salary: 80000, fees: 3500, state: 'nyc' });
  assert.equal(Math.round(nyc.netSavings), -2008);
});

test('us_tax_2026_mega_backdoor_roth and us_tax_2026_split_mileage match 2026 IRS notices', () => {
  const roth = invokeTool('us_tax_2026_mega_backdoor_roth', { age: 38, salary: 220000, employeeDeferral: 24500, employerMatch: 10000 });
  assert.equal(roth.megaBackdoorSpace, 37500);

  const miles = invokeTool('us_tax_2026_split_mileage', { h1Miles: 6000, h2Miles: 6000, marginalRate: 0.24 });
  assert.equal(miles.totalDeduction, 8910);
});

test('MCP tools/call executes us_tax_2026_1099_safe_harbor cleanly via JSON-RPC', () => {
  const resp = handleMcpMessage({
    jsonrpc: '2.0',
    id: 3,
    method: 'tools/call',
    params: {
      name: 'us_tax_2026_1099_safe_harbor',
      arguments: { netSelfEmploymentIncome: 185000, priorYearAGI: 175000, priorYearTotalTax: 42000, filingStatus: 'single' },
    },
  });
  const parsed = JSON.parse(resp.result.content[0].text);
  assert.equal(Math.round(parsed.quarterlyPayment), 10948);
});

test('glama.json and Dockerfile satisfy Glama non-root stdio MCP packaging requirements', () => {
  const glama = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'glama.json'), 'utf8'));
  assert.equal(glama.$schema, 'https://glama.ai/mcp/schemas/server.json');
  assert.ok(Array.isArray(glama.maintainers) && glama.maintainers.length >= 2);
  assert.equal(new Set(glama.maintainers).size, glama.maintainers.length);
  assert.deepEqual(glama.maintainers, ['oriancy', 'sebastienborne42400']);

  const dockerfile = fs.readFileSync(path.join(REPO_ROOT, 'Dockerfile'), 'utf8');
  assert.match(dockerfile, /^FROM\s+node:22-alpine\b/m);
  const userMatch = dockerfile.match(/^USER\s+(\S+)/m);
  assert.ok(userMatch, 'Dockerfile must set a non-root USER');
  assert.notEqual(userMatch[1], 'root');
  assert.notEqual(userMatch[1], '0');
  assert.match(dockerfile, /^ENTRYPOINT\s+\["node",\s*"\/app\/bin\/cli\.mjs",\s*"--mcp"\]/m);
  assert.doesNotMatch(dockerfile, /\b(npm\s+(ci|install)|apk\s+add|curl|wget)\b/i);

  const dockerignore = fs.readFileSync(path.join(REPO_ROOT, '.dockerignore'), 'utf8');
  assert.match(dockerignore, /^\*$/m);
  assert.match(dockerignore, /^!bin\/\*\*$/m);
  assert.match(dockerignore, /^!src\/\*\*$/m);
});

// Builds the clean-up transactions for a mainnet wallet and simulates them (read-only, nothing is signed or sent).
// Usage: node scripts/simulate-cleanup.mjs <report.json> [--out docs/mainnet-simulation.json]
import { readFileSync, writeFileSync } from 'node:fs';
import { makeRpc, CLUSTERS } from '../src/solana.mjs';
import { buildCleanup } from '../src/cleanup.mjs';
import { loadEnv } from '../src/env.mjs';

loadEnv();
const [file] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const out = process.argv.includes('--out') ? process.argv[process.argv.indexOf('--out') + 1] : null;
const report = JSON.parse(readFileSync(file, 'utf8'));
const pick = report.items.filter((i) => i.suggestClean && i.verdict !== 'dead');
const res = await buildCleanup({ rpc: makeRpc(CLUSTERS[report.cluster]), owner: report.wallet, accounts: pick.map((i) => i.account) });
const summary = {
  wallet: report.wallet,
  cluster: report.cluster,
  simulatedAt: new Date().toISOString(),
  accounts: pick.length,
  byVerdict: pick.reduce((m, i) => ((m[i.verdict] = (m[i.verdict] || 0) + 1), m), {}),
  transactions: res.transactions.length,
  simulationsPassed: res.transactions.filter((t) => t.simulation?.ok).length,
  reclaimSol: res.reclaimLamports / 1e9,
  computeUnits: res.transactions.map((t) => t.simulation?.unitsConsumed),
  failures: res.transactions.filter((t) => !t.simulation?.ok).map((t) => ({ accounts: t.accounts, err: t.simulation?.err, logs: t.simulation?.logs })),
  skipped: res.skipped,
};
console.log(JSON.stringify({ ...summary, failures: summary.failures.length }, null, 2));
if (out) writeFileSync(out, JSON.stringify(summary, null, 2));

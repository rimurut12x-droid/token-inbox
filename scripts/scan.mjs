// Usage: node scripts/scan.mjs <wallet> [mainnet|devnet] [--json out.json]
import { writeFileSync } from 'node:fs';
import { makeRpc, CLUSTERS, isValidAddress } from '../src/solana.mjs';
import { makeCoingecko } from '../src/coingecko.mjs';
import { scanWallet } from '../src/inbox.mjs';
import { fmtUsd } from '../src/classify.mjs';
import { loadEnv } from '../src/env.mjs';
import { getChips } from '../src/chips.mjs';

loadEnv();
const [wallet, cluster = 'mainnet'] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const jsonOut = process.argv.includes('--json') ? process.argv[process.argv.indexOf('--json') + 1] : null;
if (!isValidAddress(wallet || '')) {
  console.error('Usage: node scripts/scan.mjs <wallet> [mainnet|devnet] [--json out.json]');
  process.exit(1);
}
const rpc = makeRpc(CLUSTERS[cluster]);
const cg = makeCoingecko();
let lastStep = '';
const chips = cluster === 'mainnet' ? await getChips(cg) : [];
const report = await scanWallet({
  wallet, cluster, rpc, cg, chips,
  onProgress: ({ step, done, total }) => {
    if (step !== lastStep) { process.stderr.write(`\n${step}`); lastStep = step; }
    else if (total > 1 && done % 10 === 0) process.stderr.write(` ${done}/${total}`);
  },
});
process.stderr.write('\n\n');
const t = report.totals;
console.log(`Wallet ${wallet} on ${cluster}: ${t.accounts} token accounts, ${t.unasked} you never asked for, ${t.lures} scam lures.`);
console.log(`Clean up ${t.cleanable} of them to get back ${t.reclaimSol.toFixed(5)} SOL. Unasked tokens worth selling: ${fmtUsd(t.giftsUsd)}.`);
console.log(`Counts: ${JSON.stringify(report.counts)}  CoinGecko: ${report.source.coingecko}, ${report.source.coingeckoCalls} calls\n`);
for (const i of report.items) {
  console.log(`[${i.verdict.toUpperCase()}] ${i.name || '(no name)'} ${i.symbol ? `(${i.symbol})` : ''}  ${i.amount}  ${fmtUsd(i.valueUsd)}  arrived ${i.arrivedAt || '?'}`);
  for (const r of i.reasons) console.log(`    - ${r}`);
  for (const n of i.notes) console.log(`    * ${n}`);
}
if (jsonOut) writeFileSync(jsonOut, JSON.stringify(report, null, 2));

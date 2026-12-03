// Builds unsigned "burn + close" transactions. The wallet owner signs them in their own wallet.
// Every account is re-read from chain here, so nothing the browser sends is trusted.
import { PublicKey, Transaction, ComputeBudgetProgram } from '@solana/web3.js';
import { createBurnCheckedInstruction, createCloseAccountInstruction } from '@solana/spl-token';
import { getTokenAccounts, TOKEN_PROGRAM, TOKEN_2022_PROGRAM } from './solana.mjs';

export const PER_TX = 8;

/** Pure: instructions to burn the whole balance and close one token account. */
export function cleanupInstructions(owner, h) {
  const ownerKey = new PublicKey(owner);
  const programId = new PublicKey(h.program);
  const account = new PublicKey(h.account);
  const ixs = [];
  if (h.amountRaw !== '0') {
    ixs.push(createBurnCheckedInstruction(account, new PublicKey(h.mint), ownerKey, BigInt(h.amountRaw), h.decimals, [], programId));
  }
  ixs.push(createCloseAccountInstruction(account, ownerKey, ownerKey, [], programId));
  return ixs;
}

/** Pure: why an account cannot be cleaned, or null if it can. */
export function cleanupBlocker(h) {
  if (![TOKEN_PROGRAM, TOKEN_2022_PROGRAM].includes(h.program)) return 'not a token account';
  if (h.state === 'frozen') return 'frozen by its creator';
  if (h.withheld) return 'holds unclaimed transfer fees';
  return null;
}

/**
 * Select accounts and build transactions.
 * @param {{rpc, connection, owner:string, accounts?:string[], mint?:string}} opts
 *   accounts: token account addresses to clean; or mint: clean every account of that mint.
 */
export async function buildCleanup({ rpc, owner, accounts, mint, simulate = true }) {
  const held = await getTokenAccounts(rpc, owner);
  const wanted = held.filter((h) => (accounts ? accounts.includes(h.account) : h.mint === mint));
  const skipped = [];
  const ok = [];
  for (const h of wanted) {
    const why = cleanupBlocker(h);
    if (why) skipped.push({ account: h.account, mint: h.mint, reason: why });
    else ok.push(h);
  }
  if (accounts) {
    for (const a of accounts) if (!held.some((h) => h.account === a)) skipped.push({ account: a, reason: 'not owned by this wallet' });
  }

  const { value: bh } = await rpc('getLatestBlockhash', [{ commitment: 'confirmed' }]);
  const txs = [];
  for (let i = 0; i < ok.length; i += PER_TX) {
    const group = ok.slice(i, i + PER_TX);
    const tx = new Transaction({ feePayer: new PublicKey(owner), recentBlockhash: bh.blockhash });
    tx.add(ComputeBudgetProgram.setComputeUnitLimit({ units: 10_000 + group.length * 20_000 }));
    for (const h of group) tx.add(...cleanupInstructions(owner, h));
    const b64 = tx.serialize({ requireAllSignatures: false, verifySignatures: false }).toString('base64');
    let sim = null;
    if (simulate) {
      const r = await rpc('simulateTransaction', [b64, { encoding: 'base64', sigVerify: false, replaceRecentBlockhash: true, commitment: 'confirmed' }]);
      sim = { ok: !r.value.err, err: r.value.err, unitsConsumed: r.value.unitsConsumed, logs: r.value.err ? (r.value.logs || []).slice(-6) : undefined };
    }
    txs.push({
      transaction: b64,
      accounts: group.map((h) => h.account),
      reclaimLamports: group.reduce((s, h) => s + h.lamports, 0),
      simulation: sim,
    });
  }
  return {
    owner,
    blockhash: bh.blockhash,
    lastValidBlockHeight: bh.lastValidBlockHeight,
    transactions: txs,
    reclaimLamports: txs.reduce((s, t) => s + t.reclaimLamports, 0),
    skipped,
  };
}

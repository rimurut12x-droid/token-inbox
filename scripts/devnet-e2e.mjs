// End-to-end proof on Solana devnet, with real transactions:
//  1. A "spammer" key mass-drops a scam-lure token (Token-2022, name advertises a website)
//     on a test wallet and 5 other wallets in one transaction, plus a nameless junk token.
//  2. The test wallet buys a token itself (it signs), to show the "you asked for it" path.
//  3. Token Inbox scans the test wallet and must call the lure a lure, the junk junk,
//     and the bought token "yours".
//  4. The lure is burned through the Solana Action (Blink) endpoint, the junk through
//     /api/cleanup. The test wallet signs both. The accounts must be gone and the rent back.
// Writes docs/devnet-proof.json and docs/DEVNET-PROOF.md.
//
// Needs devnet SOL on the spammer key (.secrets/devnet-spammer.json). Keys are created on first run.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import assert from 'node:assert/strict';
import { Connection, Keypair, SystemProgram, Transaction, sendAndConfirmTransaction, LAMPORTS_PER_SOL } from '@solana/web3.js';
import {
  TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID, ExtensionType, getMintLen, TYPE_SIZE, LENGTH_SIZE,
  createInitializeMetadataPointerInstruction, createInitializeMintInstruction,
  createAssociatedTokenAccountIdempotentInstruction, getAssociatedTokenAddressSync,
  createMintToCheckedInstruction, MINT_SIZE,
} from '@solana/spl-token';
import { createInitializeInstruction, pack } from '@solana/spl-token-metadata';

const URL_ = process.env.SOLANA_DEVNET_RPC_URL || 'https://api.devnet.solana.com';
const conn = new Connection(URL_, 'confirmed');
mkdirSync(new URL('../.secrets/', import.meta.url), { recursive: true });

function key(name) {
  const p = new URL(`../.secrets/${name}.json`, import.meta.url);
  if (existsSync(p)) return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(p, 'utf8'))));
  const k = Keypair.generate();
  writeFileSync(p, JSON.stringify([...k.secretKey]), { mode: 0o600 });
  return k;
}
const spammer = key('devnet-spammer');
const wallet = key('devnet-wallet');
const W = wallet.publicKey.toBase58();
const log = (...a) => console.log(...a);
const proof = { cluster: 'devnet', startedAt: new Date().toISOString(), spammer: spammer.publicKey.toBase58(), wallet: W, steps: [] };
const step = (name, data) => { proof.steps.push({ name, ...data }); log(`✔ ${name}`, data.signature || ''); };

async function send(tx, signers, name, extra = {}) {
  const signature = await sendAndConfirmTransaction(conn, tx, signers, { commitment: 'confirmed' });
  step(name, { signature, ...extra });
  return signature;
}

// ---------- 0. funds ----------
const spBal = await conn.getBalance(spammer.publicKey);
log(`spammer ${spammer.publicKey.toBase58()} has ${spBal / LAMPORTS_PER_SOL} SOL; test wallet ${W}`);
if (spBal < 0.08 * LAMPORTS_PER_SOL) {
  console.error('Fund the spammer key with devnet SOL first: https://faucet.solana.com');
  process.exit(1);
}
if ((await conn.getBalance(wallet.publicKey)) < 0.02 * LAMPORTS_PER_SOL) {
  await send(new Transaction().add(SystemProgram.transfer({ fromPubkey: spammer.publicKey, toPubkey: wallet.publicKey, lamports: 0.03 * LAMPORTS_PER_SOL })), [spammer], 'Gas money for the test wallet');
}

// ---------- 1a. the lure: Token-2022 mint whose name is an ad ----------
const lureMint = Keypair.generate();
const meta = { mint: lureMint.publicKey, name: 'Claim 500 USDC at sol-rewards.xyz', symbol: 'CLAIM', uri: '', additionalMetadata: [], updateAuthority: spammer.publicKey };
const mintLen = getMintLen([ExtensionType.MetadataPointer]);
const metaLen = TYPE_SIZE + LENGTH_SIZE + pack(meta).length;
const lamports = await conn.getMinimumBalanceForRentExemption(mintLen + metaLen);
await send(
  new Transaction().add(
    SystemProgram.createAccount({ fromPubkey: spammer.publicKey, newAccountPubkey: lureMint.publicKey, space: mintLen, lamports, programId: TOKEN_2022_PROGRAM_ID }),
    createInitializeMetadataPointerInstruction(lureMint.publicKey, spammer.publicKey, lureMint.publicKey, TOKEN_2022_PROGRAM_ID),
    createInitializeMintInstruction(lureMint.publicKey, 6, spammer.publicKey, null, TOKEN_2022_PROGRAM_ID),
    createInitializeInstruction({ programId: TOKEN_2022_PROGRAM_ID, metadata: lureMint.publicKey, updateAuthority: spammer.publicKey, mint: lureMint.publicKey, mintAuthority: spammer.publicKey, name: meta.name, symbol: meta.symbol, uri: meta.uri }),
  ),
  [spammer, lureMint],
  'Spammer creates the lure token (Token-2022 with on-chain name)',
  { mint: lureMint.publicKey.toBase58(), tokenName: meta.name },
);

// ---------- 1b. mass drop: one transaction, 6 wallets ----------
const victims = [wallet.publicKey, ...Array.from({ length: 5 }, () => Keypair.generate().publicKey)];
const drop = new Transaction();
for (const v of victims) {
  const ata = getAssociatedTokenAddressSync(lureMint.publicKey, v, false, TOKEN_2022_PROGRAM_ID);
  drop.add(createAssociatedTokenAccountIdempotentInstruction(spammer.publicKey, ata, v, lureMint.publicKey, TOKEN_2022_PROGRAM_ID));
  drop.add(createMintToCheckedInstruction(lureMint.publicKey, ata, spammer.publicKey, 500_000_000n, 6, [], TOKEN_2022_PROGRAM_ID));
}
await send(drop, [spammer], 'Spammer drops 500 CLAIM on the test wallet and 5 others in one transaction');

// ---------- 1c. nameless junk token, classic SPL ----------
async function classicMint(decimals, name) {
  const m = Keypair.generate();
  await send(
    new Transaction().add(
      SystemProgram.createAccount({ fromPubkey: spammer.publicKey, newAccountPubkey: m.publicKey, space: MINT_SIZE, lamports: await conn.getMinimumBalanceForRentExemption(MINT_SIZE), programId: TOKEN_PROGRAM_ID }),
      createInitializeMintInstruction(m.publicKey, decimals, spammer.publicKey, null, TOKEN_PROGRAM_ID),
    ),
    [spammer, m],
    name,
    { mint: m.publicKey.toBase58() },
  );
  return m.publicKey;
}
const junkMint = await classicMint(6, 'Spammer creates a nameless junk token (SPL Token)');
const junkAta = getAssociatedTokenAddressSync(junkMint, wallet.publicKey);
await send(
  new Transaction().add(
    createAssociatedTokenAccountIdempotentInstruction(spammer.publicKey, junkAta, wallet.publicKey, junkMint),
    createMintToCheckedInstruction(junkMint, junkAta, spammer.publicKey, 42_000_000n, 6),
  ),
  [spammer],
  'Spammer sends 42 junk tokens to the test wallet',
);

// ---------- 2. a token the wallet asked for (it signs) ----------
const ownMint = await classicMint(2, 'A token the test wallet will buy');
const ownAta = getAssociatedTokenAddressSync(ownMint, wallet.publicKey);
const buy = new Transaction().add(
  createAssociatedTokenAccountIdempotentInstruction(wallet.publicKey, ownAta, wallet.publicKey, ownMint),
  createMintToCheckedInstruction(ownMint, ownAta, spammer.publicKey, 1000n, 2),
);
buy.feePayer = wallet.publicKey;
await send(buy, [wallet, spammer], 'Test wallet buys 10 tokens (it signs and pays)');

// ---------- 3. scan with Token Inbox ----------
process.env.PORT = '0';
const { server } = await import('../server.mjs');
await new Promise((r) => server.listen(0, r));
const base = `http://127.0.0.1:${server.address().port}`;
const api = async (path, body) => {
  if (!path.startsWith('/') || path.includes('..')) throw new Error('Invalid path');
  const r = await fetch(base + path, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {});
  const j = await r.json();
  if (!r.ok) throw new Error(`${path}: ${JSON.stringify(j)}`);
  return j;
};
async function scan() {
  const { id } = await api('/api/scan', { wallet: W, cluster: 'devnet' });
  for (;;) {
    const r = await api(`/api/scan/${id}`);
    if (r.status === 'done') return r.report;
    if (r.status === 'error') throw new Error(r.error);
    await new Promise((res) => setTimeout(res, 1000));
  }
}
// Devnet RPC can lag a moment behind confirmed transactions.
await new Promise((r) => setTimeout(r, 4000));
const before = await scan();
const byMint = (rep, m) => rep.items.find((i) => i.mint === m.toBase58());
const lure = byMint(before, lureMint.publicKey);
const junk = byMint(before, junkMint);
const own = byMint(before, ownMint);
assert.equal(lure?.verdict, 'lure', 'lure token must be called a lure');
assert.equal(lure.sender, spammer.publicKey.toBase58(), 'sender must be the spammer');
assert.equal(lure.sentToMany, 6, 'one transaction hit 6 wallets');
assert.equal(junk?.verdict, 'junk', 'nameless token from a stranger must be junk');
assert.equal(own?.asked, true, 'the bought token must count as asked-for');
assert.notEqual(own.verdict, 'lure');
step('Token Inbox scan of the test wallet', {
  verdicts: before.items.map((i) => ({ mint: i.mint, name: i.name, verdict: i.verdict, title: i.title, asked: i.asked, sender: i.sender, sentToMany: i.sentToMany, reasons: i.reasons })),
});

// ---------- 4a. burn the lure through the Solana Action (what a Blink calls) ----------
const solBefore = await conn.getBalance(wallet.publicKey);
const meta1 = await api(`/api/actions/burn?mint=${lureMint.publicKey.toBase58()}&cluster=devnet`);
assert.equal(meta1.type, 'action');
const act = await api(`/api/actions/burn?mint=${lureMint.publicKey.toBase58()}&cluster=devnet`, { account: W });
const t1 = Transaction.from(Buffer.from(act.transaction, 'base64'));
t1.recentBlockhash = (await conn.getLatestBlockhash()).blockhash;
t1.sign(wallet);
const s1 = await conn.sendRawTransaction(t1.serialize());
await conn.confirmTransaction(s1, 'confirmed');
step('Lure burned through the Solana Action endpoint, signed by the test wallet', { signature: s1, actionTitle: meta1.title, actionMessage: act.message });

// ---------- 4b. burn the junk through the app's clean-up endpoint ----------
const plan = await api('/api/cleanup', { wallet: W, cluster: 'devnet', accounts: [junk.account] });
assert.equal(plan.transactions.length, 1);
assert.ok(plan.transactions[0].simulation.ok, `simulation must pass: ${JSON.stringify(plan.transactions[0].simulation)}`);
const t2 = Transaction.from(Buffer.from(plan.transactions[0].transaction, 'base64'));
t2.recentBlockhash = (await conn.getLatestBlockhash()).blockhash;
t2.sign(wallet);
const s2 = await conn.sendRawTransaction(t2.serialize());
await conn.confirmTransaction(s2, 'confirmed');
step('Junk burned through /api/cleanup (simulated first), signed by the test wallet', { signature: s2, simulatedUnits: plan.transactions[0].simulation.unitsConsumed });

// ---------- 5. verify ----------
await new Promise((r) => setTimeout(r, 3000));
const lureAta = getAssociatedTokenAddressSync(lureMint.publicKey, wallet.publicKey, false, TOKEN_2022_PROGRAM_ID);
assert.equal(await conn.getAccountInfo(lureAta), null, 'lure account must be closed');
assert.equal(await conn.getAccountInfo(junkAta), null, 'junk account must be closed');
assert.notEqual(await conn.getAccountInfo(ownAta), null, 'the bought token must be untouched');
const solAfter = await conn.getBalance(wallet.publicKey);
const after = await scan();
assert.ok(!after.items.some((i) => ['lure', 'junk'].includes(i.verdict)), 'inbox must be clean after');
step('Verified: both accounts closed, bought token untouched, inbox clean', {
  walletSolBefore: solBefore / LAMPORTS_PER_SOL,
  walletSolAfter: solAfter / LAMPORTS_PER_SOL,
  netSolBack: (solAfter - solBefore) / LAMPORTS_PER_SOL,
  remaining: after.items.map((i) => ({ name: i.name, verdict: i.verdict })),
});

server.close();
proof.finishedAt = new Date().toISOString();
writeFileSync(new URL('../docs/devnet-proof.json', import.meta.url), JSON.stringify(proof, null, 2));
const link = (s) => `[${s.slice(0, 8)}…](https://solscan.io/tx/${s}?cluster=devnet)`;
const md = [
  '# Devnet proof',
  '',
  `Run of \`npm run e2e\` on Solana devnet, ${proof.startedAt.slice(0, 16).replace('T', ' ')} UTC. Every step is a real transaction.`,
  '',
  `- Spammer key: \`${proof.spammer}\``,
  `- Test wallet: \`${proof.wallet}\``,
  '',
  '| # | Step | Transaction |',
  '|---|---|---|',
  ...proof.steps.map((s, i) => `| ${i + 1} | ${s.name} | ${s.signature ? link(s.signature) : ''} |`),
  '',
  '## What Token Inbox said before the clean-up',
  '',
  ...proof.steps.find((s) => s.verdicts).verdicts.flatMap((v) => [`**${v.name || '(no name)'}**: ${v.title}`, ...v.reasons.map((r) => `- ${r}`), '']),
  '## After',
  '',
  (() => {
    const v = proof.steps.at(-1);
    return `Test wallet SOL ${v.walletSolBefore} before the two burns, ${v.walletSolAfter} after: ${v.netSolBack > 0 ? '+' : ''}${v.netSolBack.toFixed(6)} SOL net of fees. Left in the inbox: ${v.remaining.map((r) => `${r.name || 'unnamed'} (${r.verdict})`).join(', ') || 'nothing'}.`;
  })(),
  '',
].join('\n');
writeFileSync(new URL('../docs/DEVNET-PROOF.md', import.meta.url), md);
log('\nAll checks passed. Wrote docs/devnet-proof.json and docs/DEVNET-PROOF.md');
process.exit(0);

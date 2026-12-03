// Scan a wallet: every token account, how it arrived, what CoinGecko knows about it,
// and a plain-English verdict for each one.
import { getTokenAccounts, getMints, getMetaplexMetadata, getOrigin, mapLimit } from './solana.mjs';
import { classify, LAMPORTS_PER_SOL } from './classify.mjs';

const ORDER = { lure: 0, fake: 0.5, trap: 1, junk: 2, dead: 3, empty: 4, gift: 5, dust: 6, stuck: 7, keep: 8 };

export async function scanWallet({ wallet, cluster, rpc, cg, chips = [], onProgress = () => {}, limits = {} }) {
  const maxOrigins = limits.maxOrigins ?? 150;
  const maxInfo = limits.maxInfo ?? (cg?.plan === 'public' ? 12 : 40);
  const startedAt = new Date().toISOString();

  onProgress({ step: 'Reading your token accounts on Solana', done: 0, total: 1 });
  const holdings = await getTokenAccounts(rpc, wallet);
  const mints = [...new Set(holdings.map((h) => h.mint))];

  onProgress({ step: 'Reading each token\'s mint and name', done: 0, total: 1 });
  const mintInfo = await getMints(rpc, mints);
  const needMeta = mints.filter((m) => !mintInfo.get(m)?.metadata);
  const metaplex = await getMetaplexMetadata(rpc, needMeta);
  const meta = (m) => mintInfo.get(m)?.metadata || metaplex.get(m) || null;

  // Market data: CoinGecko indexes mainnet only.
  let markets = new Map();
  if (cg && cluster === 'mainnet') {
    onProgress({ step: 'Asking CoinGecko which tokens have a market', done: 0, total: 1 });
    markets = await cg.tokensMulti(holdings.filter((h) => h.amountRaw !== '0').map((h) => h.mint));
  }

  // Origins: who put each token here? Skip empty accounts (nothing to explain).
  const withBalance = holdings.filter((h) => h.amountRaw !== '0');
  const toTrace = withBalance.slice(0, maxOrigins);
  let traced = 0;
  const origins = new Map();
  await mapLimit(toTrace, 3, async (h) => {
    try {
      origins.set(h.account, await getOrigin(rpc, { wallet, account: h.account, mint: h.mint }));
    } catch (err) {
      origins.set(h.account, { known: false, error: String(err.message || err) });
    }
    traced++;
    onProgress({ step: 'Finding out who sent each token', done: traced, total: toTrace.length });
  });

  // Security and holder data for unsolicited tokens that have a market (the ones worth a closer look).
  const infos = new Map();
  if (cg && cluster === 'mainnet') {
    const candidates = withBalance
      .filter((h) => markets.has(h.mint) && origins.get(h.account)?.walletSigned !== true)
      .sort((a, b) => (markets.get(a.mint)?.reserveUsd ?? 0) - (markets.get(b.mint)?.reserveUsd ?? 0))
      .slice(0, maxInfo);
    let n = 0;
    for (const h of candidates) {
      onProgress({ step: 'Checking holders and honeypot flags on CoinGecko', done: n, total: candidates.length });
      try {
        infos.set(h.mint, await cg.tokenInfo(h.mint));
      } catch {
        /* keep going without it */
      }
      n++;
    }
  }

  const items = holdings.map((h) => {
    const c = classify(h, {
      mintInfo: mintInfo.get(h.mint),
      meta: meta(h.mint),
      market: markets.get(h.mint) || null,
      info: infos.get(h.mint) || null,
      origin: origins.get(h.account) || null,
      chips,
      marketChecked: cluster === 'mainnet' && !!cg,
    });
    const o = origins.get(h.account);
    const m = markets.get(h.mint);
    return {
      ...c,
      mint: h.mint,
      account: h.account,
      program: h.program,
      amount: h.uiAmount,
      amountRaw: h.amountRaw,
      decimals: h.decimals,
      image: m?.image || null,
      topPool: m?.topPool || null,
      holders: infos.get(h.mint)?.holders ?? null,
      gtScore: infos.get(h.mint)?.gtScore ?? null,
      arrivedAt: o?.blockTime ? new Date(o.blockTime * 1000).toISOString() : null,
      sender: o?.known && !o.walletSigned ? o.sender : null,
      originSignature: o?.signature || null,
      sentToMany: o?.sentToMany ?? null,
    };
  });

  items.sort((a, b) => ORDER[a.verdict] - ORDER[b.verdict] || (b.arrivedAt || '').localeCompare(a.arrivedAt || ''));

  const counts = {};
  for (const it of items) counts[it.verdict] = (counts[it.verdict] || 0) + 1;
  const suggested = items.filter((i) => i.suggestClean);
  const unasked = items.filter((i) => i.asked === false);
  return {
    wallet,
    cluster,
    startedAt,
    finishedAt: new Date().toISOString(),
    totals: {
      accounts: items.length,
      unasked: unasked.length,
      lures: counts.lure || 0,
      fakes: counts.fake || 0,
      cleanable: suggested.length,
      reclaimSol: suggested.reduce((s, i) => s + i.reclaimSol, 0),
      giftsUsd: items.filter((i) => i.verdict === 'gift').reduce((s, i) => s + (i.valueUsd || 0), 0),
      traced: toTrace.length,
      untraced: withBalance.length - toTrace.length,
    },
    counts,
    items,
    source: { coingecko: cg ? cg.plan : 'off', coingeckoCalls: cg ? cg.calls.count : 0, lamportsPerSol: LAMPORTS_PER_SOL },
  };
}

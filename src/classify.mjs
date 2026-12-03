// Turns raw facts about one token in a wallet into a plain-English verdict.
// Pure functions only, so every rule is unit tested.

const DOMAIN = /\b([a-z0-9-]{2,}\.(?:com|io|xyz|net|org|app|fun|site|top|online|live|pro|gg|co|me|info|club|vip|claim|link|ly|cc|world|digital|finance|network|space|lol|to|tech|store|click|icu|bet|win|zone|cloud|events?))\b/i;
const LURE_WORDS = /\b(claim|claimable|reward|rewards|airdrop|voucher|visit|bonus|giveaway|eligible|redeem|free|gift|prize|winner|activate|unlock)\b/i;
const MONEY_BAIT = /(\$\s?\d[\d,.]*\s?(k|m)?\b|\b\d[\d,.]*\s?(usdc|usdt|sol|jup)\b)/i;
const LINK_BAIT = /(https?:\/\/|www\.|t\.me\/|discord\.gg\/|bit\.ly)/i;

export const LAMPORTS_PER_SOL = 1_000_000_000;

/** Pure: does a token's name or symbol read like an ad for a phishing site? */
export function lureSignals(name = '', symbol = '') {
  const text = `${name} ${symbol}`.trim();
  const out = [];
  const link = text.match(LINK_BAIT);
  const domain = text.match(DOMAIN);
  if (link || domain) out.push({ kind: 'link', text: (domain?.[1] || link[0]).toLowerCase() });
  const word = text.match(LURE_WORDS);
  if (word) out.push({ kind: 'word', text: word[1].toLowerCase() });
  const money = text.match(MONEY_BAIT);
  if (money) out.push({ kind: 'money', text: money[0].trim() });
  return out;
}

export function isLure(signals) {
  // A link alone is enough. Bait words or money amounts need each other.
  return signals.some((s) => s.kind === 'link') || (signals.some((s) => s.kind === 'word') && signals.some((s) => s.kind === 'money'));
}

const norm = (s) => String(s || '').toLowerCase().replace(/[$\s._-]/g, '');

/**
 * Pure: is this token dressed up as a well-known coin it is not?
 * chips: [{ id, symbol, name, mint }] from CoinGecko. A token that CoinGecko lists
 * as a coin in its own right (coingeckoId set) is never called a copy.
 */
export function findImpersonation({ name, symbol, mint, coingeckoId }, chips = []) {
  if (coingeckoId) return null;
  const sym = norm(symbol);
  const nm = norm(name);
  for (const c of chips) {
    if (c.mint === mint) return null;
  }
  for (const c of chips) {
    const symHit = sym.length >= 2 && sym === norm(c.symbol);
    const nameHit = nm.length >= 4 && nm === norm(c.name);
    if (symHit || nameHit) return c;
  }
  return null;
}

export const short = (a) => (a ? `${a.slice(0, 4)}…${a.slice(-4)}` : '');

export function fmtUsd(n) {
  if (n == null || !Number.isFinite(n)) return 'unknown';
  if (n === 0) return '$0';
  if (n < 0.01) return '<$0.01';
  if (n < 1000) return `$${n.toFixed(2)}`;
  return `$${Math.round(n).toLocaleString('en-US')}`;
}

export function fmtCount(n) {
  return Number(n).toLocaleString('en-US');
}

/**
 * Classify one holding.
 * @param {object} h holding: { mint, uiAmount, decimals, amountRaw, state, lamports, program, withheld }
 * @param {object} ctx { mintInfo, meta, market, info, origin }
 */
export function classify(h, { mintInfo = null, meta = null, market = null, info = null, origin = null, chips = [], marketChecked = true } = {}) {
  const name = market?.name || meta?.name || '';
  const symbol = market?.symbol || meta?.symbol || '';
  const reasons = [];
  const notes = [];
  const isNft = h.decimals === 0 && h.amountRaw === '1';
  const empty = h.amountRaw === '0';
  const price = market?.priceUsd ?? null;
  const valueUsd = price != null ? price * h.uiAmount : null;
  const liquidity = market?.reserveUsd ?? null;
  const ext = mintInfo?.extensions || {};

  // 1. Did the owner ask for it?
  let asked = null; // true | false | null (unknown)
  if (origin?.known) asked = origin.walletSigned;
  if (asked === false) {
    reasons.push(
      origin.how === 'minted'
        ? 'You never signed for this. The creator printed it straight into your wallet.'
        : 'You never signed for this. Someone else sent it to you.',
    );
    if (origin.sentToMany >= 5) reasons.push(`That one transaction dropped it on ${fmtCount(origin.sentToMany)} wallets at once. That is a mass mailing, not a personal gift.`);
  } else if (asked === true) {
    reasons.push('You signed the transaction that brought it in (a swap, buy or claim).');
  }

  // 2. Lure text.
  const lure = lureSignals(name, symbol);
  const lured = isLure(lure);
  if (lured) {
    const link = lure.find((s) => s.kind === 'link');
    reasons.push(
      link
        ? `Its name advertises a website (${link.text}). Scam drops use the token name as an ad to send you to a page that empties your wallet. Do not open it.`
        : 'Its name promises free money. Real projects do not announce rewards in a token name.',
    );
  }

  // 2b. A copy of a well-known coin?
  const copyOf = findImpersonation({ name, symbol, mint: h.mint, coingeckoId: market?.coingeckoId }, chips);
  if (copyOf) {
    reasons.push(
      `It calls itself ${copyOf.symbol.toUpperCase()}, but the real ${copyOf.name} on Solana is a different token (${short(copyOf.mint)}, per CoinGecko). This one is a look-alike.`,
    );
  }

  // 3. Market facts from CoinGecko.
  if (!market && !marketChecked) {
    reasons.push('No market check: CoinGecko covers mainnet tokens, and this is a devnet token.');
  } else if (!market) {
    reasons.push('CoinGecko has no market for it: nobody is buying it on any Solana exchange it tracks.');
  } else if (liquidity != null && liquidity < 1000) {
    reasons.push(`CoinGecko shows only ${fmtUsd(liquidity)} in its trading pools, so any sale would get next to nothing.`);
  }
  if (info?.holders && liquidity != null && info.holders > 1000 && liquidity < 5000) {
    reasons.push(`${fmtCount(info.holders)} wallets hold it but only ${fmtUsd(liquidity)} is there to buy it. Most of them got it the way you did.`);
  }
  const honeypot = info?.isHoneypot === 'yes' || info?.isHoneypot === true;
  if (honeypot) reasons.push('CoinGecko flags it as a honeypot: you can buy it but not sell it.');

  // 4. Token-2022 tricks and freezes.
  if (ext.permanentDelegate) notes.push('Its creator kept a master key: they can move or burn your copy whenever they like.');
  if (ext.nonTransferable) notes.push('It is non-transferable: you cannot sell or send it.');
  if (ext.transferHook) notes.push('Every transfer runs the creator\'s own program. Selling it means running code you have not seen.');
  if (h.state === 'frozen') notes.push('Its creator froze your copy. You cannot sell, send, burn or close it.');

  // 5. Can we clean it up (burn + close the account, get the rent back)?
  let blocked = null;
  if (h.state === 'frozen') blocked = 'frozen by its creator';
  else if (h.withheld) blocked = 'it holds unclaimed transfer fees, so the account cannot be closed';
  const canClean = !blocked;
  const reclaimSol = (h.lamports || 0) / LAMPORTS_PER_SOL;

  // 6. Verdict.
  let verdict;
  const worthSomething = valueUsd != null && valueUsd >= 1 && liquidity != null && liquidity >= 1000 && !honeypot && !ext.nonTransferable;
  if (empty) verdict = 'empty';
  else if (lured) verdict = 'lure';
  else if (copyOf) verdict = 'fake';
  else if (honeypot) verdict = 'trap';
  else if (h.state === 'frozen') verdict = 'stuck';
  else if (worthSomething) verdict = asked === false ? 'gift' : 'keep';
  else if (!market || valueUsd == null || valueUsd < 0.01) verdict = asked === true ? 'dead' : 'junk';
  else verdict = asked === true ? 'keep' : 'dust';

  if (verdict === 'empty') reasons.unshift('The balance is zero, but the empty account still holds your SOL as rent.');
  if (verdict === 'gift') notes.push('If you withdrew this from an exchange or a friend sent it, this is normal. It has a real market.');

  const VERDICTS = {
    lure: { title: 'Scam lure. Do not visit the link.', action: 'Burn it and take your SOL back.' },
    fake: { title: `Fake ${copyOf?.symbol?.toUpperCase() || 'copy'}. Not the real coin.`, action: 'Burn it and take your SOL back.' },
    trap: { title: 'Honeypot. You can not sell it.', action: 'Burn it and take your SOL back.' },
    stuck: { title: 'Frozen by its creator.', action: 'Nothing to do. Ignore it.' },
    junk: { title: 'Worthless drop.', action: 'Burn it and take your SOL back.' },
    dead: { title: 'Bought, now worth nothing.', action: 'Burn it and take your SOL back, unless you want the memento.' },
    gift: { title: 'Sent to you, and it is worth something.', action: `You could sell it for about ${fmtUsd(valueUsd)}.` },
    keep: { title: 'Yours, with a real market.', action: 'Keep it.' },
    dust: { title: 'Real token, tiny amount.', action: 'Your call. Burning it gives back more SOL than it is worth.' },
    empty: { title: 'Empty account.', action: 'Close it and take your SOL back.' },
  };

  const suggestClean = canClean && ['lure', 'fake', 'trap', 'junk', 'dead', 'empty'].includes(verdict);
  return {
    verdict,
    title: VERDICTS[verdict].title,
    action: blocked ? `Cannot clean up: ${blocked}.` : VERDICTS[verdict].action,
    reasons,
    notes,
    name: name || null,
    symbol: symbol || null,
    isNft,
    valueUsd,
    liquidityUsd: liquidity,
    asked,
    canClean,
    suggestClean,
    reclaimSol,
    copyOf: copyOf ? { symbol: copyOf.symbol, name: copyOf.name, mint: copyOf.mint, id: copyOf.id } : null,
  };
}

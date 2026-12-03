import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classify, lureSignals, isLure, findImpersonation } from '../src/classify.mjs';

const base = { mint: 'Mint1111111111111111111111111111111111111111', account: 'Acc1', uiAmount: 1000, decimals: 6, amountRaw: '1000000000', state: 'initialized', lamports: 2039280, program: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA', withheld: false };
const sent = { known: true, walletSigned: false, how: 'transfer', sender: 'Spammer', sentToMany: 9 };
const mine = { known: true, walletSigned: true, how: 'transfer', sender: 'Me', sentToMany: 1 };
const chips = [
  { id: 'official-trump', symbol: 'trump', name: 'Official Trump', mint: '6p6xgHyF7AeE6TZkSmFsko444wqoP15icUSqi2jfGiPN' },
  { id: 'usd-coin', symbol: 'usdc', name: 'USDC', mint: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v' },
  { id: 'threshold-network-token', symbol: 't', name: 'Threshold Network', mint: '4Njvi3928U3figEF5tf8xvjLC5GqUN33oe4XTJNe7xXC' },
];

test('lure: a domain in the name is enough', () => {
  assert.ok(isLure(lureSignals('ZACK Airdrop | zackmorris.app', 'aZACK')));
  assert.ok(isLure(lureSignals('rugs.fun top solana casino with', 'rugsfun')));
  assert.ok(isLure(lureSignals('Visit t.me/freesol', 'FREE')));
});

test('lure: bait words need a money amount, and normal names pass', () => {
  assert.ok(isLure(lureSignals('Claim 500 USDC now', 'CLAIM')));
  assert.ok(!isLure(lureSignals('Airdrop Season', 'AIR')));
  assert.ok(!isLure(lureSignals('dogwifhat', '$WIF')));
  assert.ok(!isLure(lureSignals('Jupiter', 'JUP')));
  assert.ok(!isLure(lureSignals('Wrapped Ether (Wormhole)', 'WETH')));
});

test('impersonation: same symbol, different mint, not a listed coin', () => {
  assert.equal(findImpersonation({ name: 'OFFICIAL TRUMP', symbol: 'TRUMP', mint: 'Fake1', coingeckoId: null }, chips)?.id, 'official-trump');
  assert.equal(findImpersonation({ name: 'USD Coin', symbol: '$USDC', mint: 'Fake2', coingeckoId: null }, chips)?.id, 'usd-coin');
});

test('impersonation: the real mint, listed coins and one-letter symbols are not copies', () => {
  assert.equal(findImpersonation({ name: 'Official Trump', symbol: 'TRUMP', mint: chips[0].mint, coingeckoId: null }, chips), null);
  assert.equal(findImpersonation({ name: 'Trump Wif', symbol: 'TRUMP', mint: 'X', coingeckoId: 'some-listed-coin' }, chips), null);
  assert.equal(findImpersonation({ name: 'T', symbol: 'T', mint: 'X', coingeckoId: null }, chips), null);
});

test('unsolicited lure is flagged and suggested for clean-up', () => {
  const c = classify(base, { meta: { name: 'Claim at solreward.xyz', symbol: 'GIFT' }, origin: sent });
  assert.equal(c.verdict, 'lure');
  assert.ok(c.suggestClean);
  assert.equal(c.reclaimSol, 0.00203928);
  assert.ok(c.reasons.some((r) => r.includes('9 wallets')));
  assert.ok(c.reasons.some((r) => r.includes('solreward.xyz')));
});

test('fake copy of a blue chip', () => {
  const c = classify(base, { meta: { name: 'OFFICIAL TRUMP', symbol: 'TRUMP' }, origin: sent, chips });
  assert.equal(c.verdict, 'fake');
  assert.match(c.title, /Fake TRUMP/);
  assert.equal(c.copyOf.mint, chips[0].mint);
});

test('sent token with a real market is a gift, not junk', () => {
  const market = { name: 'Bonk', symbol: 'Bonk', priceUsd: 0.01, reserveUsd: 1_000_000, coingeckoId: 'bonk' };
  const c = classify(base, { market, origin: sent });
  assert.equal(c.verdict, 'gift');
  assert.equal(c.valueUsd, 10);
  assert.ok(!c.suggestClean);
});

test('own purchase that died is "dead", own valuable token is "keep"', () => {
  const dead = classify(base, { market: { name: 'X', symbol: 'X', priceUsd: 0.000000001, reserveUsd: 30 }, origin: mine });
  assert.equal(dead.verdict, 'dead');
  const keep = classify(base, { market: { name: 'Y', symbol: 'Y', priceUsd: 2, reserveUsd: 50_000, coingeckoId: 'y' }, origin: mine });
  assert.equal(keep.verdict, 'keep');
});

test('no market and unsolicited is junk; thin market value is spelled out', () => {
  const junk = classify(base, { meta: { name: 'Pepe On Fire', symbol: 'PFIRE' }, origin: sent });
  assert.equal(junk.verdict, 'junk');
  assert.ok(junk.reasons.some((r) => r.includes('no market')));
  const thin = classify(base, { market: { name: 'K', symbol: 'K', priceUsd: 0.000001, reserveUsd: 250 }, info: { holders: 11792 }, origin: sent });
  assert.ok(thin.reasons.some((r) => r.includes('11,792 wallets hold it')));
});

test('honeypot flag from CoinGecko wins over a price', () => {
  const c = classify(base, { market: { name: 'H', symbol: 'H', priceUsd: 5, reserveUsd: 100_000 }, info: { isHoneypot: 'yes' }, origin: sent });
  assert.equal(c.verdict, 'trap');
});

test('frozen accounts cannot be cleaned; withheld fees block closing', () => {
  const frozen = classify({ ...base, state: 'frozen' }, { meta: { name: 'rugs.fun casino', symbol: 'R' }, origin: sent, mintInfo: { extensions: { permanentDelegate: { delegate: 'x' } } } });
  assert.equal(frozen.verdict, 'lure');
  assert.equal(frozen.canClean, false);
  assert.match(frozen.action, /frozen/);
  assert.ok(frozen.notes.some((n) => n.includes('master key')));
  const withheld = classify({ ...base, withheld: true }, { origin: sent });
  assert.equal(withheld.canClean, false);
});

test('empty account is offered for closing', () => {
  const c = classify({ ...base, amountRaw: '0', uiAmount: 0 }, {});
  assert.equal(c.verdict, 'empty');
  assert.ok(c.suggestClean);
});

test('devnet tokens say the market was not checked instead of "no market"', () => {
  const c = classify(base, { meta: { name: 'X', symbol: 'X' }, origin: sent, marketChecked: false });
  assert.ok(c.reasons.some((r) => r.includes('devnet')));
  assert.ok(!c.reasons.some((r) => r.includes('CoinGecko has no market')));
  assert.equal(c.verdict, 'junk');
});

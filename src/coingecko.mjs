// CoinGecko onchain API client (Solana network).
// - CG_API_KEY + CG_PLAN=pro  -> https://pro-api.coingecko.com/api/v3/onchain (Analyst/Lite/Pro keys)
// - CG_API_KEY + CG_PLAN=demo -> https://api.coingecko.com/api/v3/onchain    (free Demo keys)
// - no key                    -> https://api.geckoterminal.com/api/v2           (CoinGecko's public onchain API)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function coingeckoConfig(env = process.env) {
  const key = env.CG_API_KEY || '';
  const plan = (env.CG_PLAN || (key ? 'pro' : 'public')).toLowerCase();
  if (key && plan === 'pro') return { base: 'https://pro-api.coingecko.com/api/v3/onchain', coinBase: 'https://pro-api.coingecko.com/api/v3', headers: { 'x-cg-pro-api-key': key }, plan, minGapMs: 130 };
  if (key && plan === 'demo') return { base: 'https://api.coingecko.com/api/v3/onchain', coinBase: 'https://api.coingecko.com/api/v3', headers: { 'x-cg-demo-api-key': key }, plan, minGapMs: 2100 };
  return { base: 'https://api.geckoterminal.com/api/v2', coinBase: 'https://api.coingecko.com/api/v3', headers: {}, plan: 'public', minGapMs: 2100 };
}

export function makeCoingecko(cfg = coingeckoConfig(), { fetchImpl = fetch, retries = 4 } = {}) {
  let last = 0;
  let queue = Promise.resolve();
  const calls = { count: 0 };

  // Serialise requests and keep a minimum gap so we stay inside the plan's rate limit.
  async function get(path, base = cfg.base) {
    const run = async () => {
      for (let attempt = 0; ; attempt++) {
        const wait = last + cfg.minGapMs - Date.now();
        if (wait > 0) await sleep(wait);
        last = Date.now();
        calls.count++;
        const res = await fetchImpl(base + path, { headers: { accept: 'application/json', ...cfg.headers } });
        if (res.status === 404) return null;
        if (res.status === 429 || res.status >= 500) {
          if (attempt >= retries) throw new Error(`CoinGecko ${path}: HTTP ${res.status}`);
          await sleep(1500 * 2 ** attempt);
          continue;
        }
        if (!res.ok) throw new Error(`CoinGecko ${path}: HTTP ${res.status}`);
        return res.json();
      }
    };
    const p = queue.then(run, run);
    queue = p.catch(() => {});
    return p;
  }

  /** Price, liquidity and top pools for up to 30 mints per call. */
  async function tokensMulti(mints) {
    const out = new Map();
    for (let i = 0; i < mints.length; i += 30) {
      const chunk = mints.slice(i, i + 30);
      const body = await get(`/networks/solana/tokens/multi/${chunk.join(',')}?include=top_pools`);
      if (!body) continue;
      const pools = new Map((body.included || []).filter((x) => x.type === 'pool').map((p) => [p.id, p.attributes]));
      for (const t of body.data || []) {
        const a = t.attributes;
        const top = (t.relationships?.top_pools?.data || []).map((r) => pools.get(r.id)).filter(Boolean);
        out.set(a.address, {
          name: a.name,
          symbol: a.symbol,
          image: a.image_url && a.image_url !== 'missing.png' ? a.image_url : null,
          priceUsd: a.price_usd == null ? null : Number(a.price_usd),
          reserveUsd: a.total_reserve_in_usd == null ? null : Number(a.total_reserve_in_usd),
          volume24hUsd: a.volume_usd?.h24 == null ? null : Number(a.volume_usd.h24),
          marketCapUsd: a.market_cap_usd == null ? null : Number(a.market_cap_usd),
          coingeckoId: a.coingecko_coin_id || null,
          topPool: top[0]
            ? {
                name: top[0].name,
                address: top[0].address,
                reserveUsd: Number(top[0].reserve_in_usd || 0),
                createdAt: top[0].pool_created_at,
                sells24h: top[0].transactions?.h24?.sells ?? null,
                buys24h: top[0].transactions?.h24?.buys ?? null,
              }
            : null,
        });
      }
    }
    return out;
  }

  /** Security and holder data for one mint. */
  async function tokenInfo(mint) {
    const body = await get(`/networks/solana/tokens/${mint}/info`);
    if (!body?.data) return null;
    const a = body.data.attributes;
    return {
      gtScore: a.gt_score ?? null,
      verified: !!a.gt_verified,
      holders: a.holders?.count ?? null,
      top10Pct: a.holders?.distribution_percentage?.top_10 ? Number(a.holders.distribution_percentage.top_10) : null,
      mintAuthority: a.mint_authority ?? null,
      freezeAuthority: a.freeze_authority ?? null,
      isHoneypot: a.is_honeypot ?? null,
      websites: a.websites || [],
      twitter: a.twitter_handle || null,
    };
  }

  /**
   * The real Solana mints of well-known coins, keyed by lower-case symbol and name.
   * Used to spot copies: a token called "TRUMP" whose mint is not the real TRUMP mint.
   * Sources: /coins/markets (top Solana-ecosystem coins and top coins overall) and
   * /coins/list?include_platform=true (each coin's Solana mint).
   */
  async function blueChips() {
    const [eco, top, list] = [
      await get('/coins/markets?vs_currency=usd&category=solana-ecosystem&order=market_cap_desc&per_page=250&page=1', cfg.coinBase),
      await get('/coins/markets?vs_currency=usd&order=market_cap_desc&per_page=150&page=1', cfg.coinBase),
      await get('/coins/list?include_platform=true', cfg.coinBase),
    ];
    const mintById = new Map((list || []).filter((c) => c.platforms?.solana).map((c) => [c.id, c.platforms.solana]));
    const chips = [];
    const seen = new Set();
    for (const c of [...(top || []), ...(eco || [])]) {
      const mint = c.id === 'solana' ? 'So11111111111111111111111111111111111111112' : mintById.get(c.id);
      if (!mint || seen.has(c.id)) continue;
      seen.add(c.id);
      chips.push({ id: c.id, symbol: c.symbol, name: c.name, mint, rank: c.market_cap_rank ?? null });
    }
    return chips;
  }

  return { get, tokensMulti, tokenInfo, blueChips, calls, plan: cfg.plan };
}

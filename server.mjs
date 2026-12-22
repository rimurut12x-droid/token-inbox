// Token Inbox server: static UI, wallet scans, clean-up transactions, and a Solana Action (Blink).
import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { loadEnv } from './src/env.mjs';
import { makeRpc, CLUSTERS, isValidAddress, getTokenAccounts, getMints, getMetaplexMetadata } from './src/solana.mjs';
import { makeCoingecko } from './src/coingecko.mjs';
import { scanWallet } from './src/inbox.mjs';
import { buildCleanup } from './src/cleanup.mjs';
import { getChips } from './src/chips.mjs';

loadEnv();
const ROOT = fileURLToPath(new URL('.', import.meta.url));
const PORT = Number(process.env.PORT || 8787);
const cg = makeCoingecko();
const rpcs = { mainnet: makeRpc(CLUSTERS.mainnet), devnet: makeRpc(CLUSTERS.devnet) };
const CHAIN_IDS = { mainnet: 'solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp', devnet: 'solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1' };

const jobs = new Map(); // id -> job
const cache = new Map(); // `${cluster}:${wallet}` -> { at, report }
const CACHE_MS = 10 * 60 * 1000;
const MAX_RUNNING = Number(process.env.MAX_SCANS || 2);

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.ico': 'image/x-icon', '.webp': 'image/webp' };
const ACTION_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET,POST,PUT,OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, Content-Encoding, Accept-Encoding, X-Action-Version, X-Blockchain-Ids',
  'Access-Control-Expose-Headers': 'X-Action-Version, X-Blockchain-Ids',
  'X-Action-Version': '2.4',
};

function send(res, status, body, headers = {}) {
  const isJson = typeof body !== 'string' && !Buffer.isBuffer(body);
  res.writeHead(status, { 'content-type': isJson ? 'application/json' : 'text/plain', 'cache-control': 'no-store', ...headers });
  res.end(isJson ? JSON.stringify(body) : body);
}

async function readJson(req, limit = 64 * 1024) {
  let size = 0;
  const chunks = [];
  for await (const c of req) {
    size += c.length;
    if (size > limit) throw Object.assign(new Error('Body too large'), { status: 413 });
    chunks.push(c);
  }
  if (!chunks.length) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw Object.assign(new Error('Invalid JSON'), { status: 400 });
  }
}

const clusterOf = (c) => (c === 'devnet' ? 'devnet' : 'mainnet');

function startScan(wallet, cluster) {
  const key = `${cluster}:${wallet}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) {
    const id = randomUUID();
    jobs.set(id, { id, status: 'done', progress: { step: 'Done' }, report: hit.report, cached: true, at: Date.now() });
    return id;
  }
  for (const j of jobs.values()) if (j.key === key && j.status === 'running') return j.id;
  const running = [...jobs.values()].filter((j) => j.status === 'running').length;
  if (running >= MAX_RUNNING) throw Object.assign(new Error('Busy scanning other wallets. Try again in a minute.'), { status: 429 });

  const id = randomUUID();
  const job = { id, key, status: 'running', progress: { step: 'Starting' }, at: Date.now() };
  jobs.set(id, job);
  void (async () => {
    try {
      const chips = cluster === 'mainnet' ? await getChips(cg) : [];
      const report = await scanWallet({ wallet, cluster, rpc: rpcs[cluster], cg, chips, onProgress: (p) => (job.progress = p) });
      job.report = report;
      job.status = 'done';
      cache.set(key, { at: Date.now(), report });
    } catch (err) {
      job.status = 'error';
      job.error = String(err.message || err);
    }
  })();
  return id;
}

setInterval(() => {
  for (const [id, j] of jobs) if (Date.now() - j.at > 30 * 60 * 1000) jobs.delete(id);
}, 60_000).unref();

// ---------- Solana Action: "Burn this token" ----------
const defang = (s) => s.replace(/\./g, '[.]').replace(/https?:\/\//gi, '');

async function tokenLabel(mint, cluster) {
  if (cluster === 'mainnet') {
    try {
      const t = (await cg.tokensMulti([mint])).get(mint);
      if (t) return t.symbol || t.name;
    } catch {
      /* fall through to onchain metadata */
    }
  }
  try {
    const rpc = rpcs[cluster];
    const m = (await getMints(rpc, [mint])).get(mint);
    const meta = m?.metadata || (await getMetaplexMetadata(rpc, [mint])).get(mint);
    const name = meta?.symbol || meta?.name;
    if (name) return `"${defang(name).slice(0, 40)}"`;
  } catch {
    /* fall through */
  }
  return `${mint.slice(0, 4)}…${mint.slice(-4)}`;
}

async function actionGet(url, res) {
  const mint = url.searchParams.get('mint');
  const cluster = clusterOf(url.searchParams.get('cluster'));
  const origin = `${url.protocol}//${url.host}`;
  if (!isValidAddress(mint || '')) return send(res, 400, { message: 'Add ?mint=<token mint address>' }, ACTION_HEADERS);
  const label = await tokenLabel(mint, cluster);
  send(
    res,
    200,
    {
      type: 'action',
      icon: `${origin}/og.png`,
      title: `Got ${label} in your wallet without asking?`,
      description: `Token Inbox: burn every ${label} you hold and close the empty account, so the rent SOL comes back to you. Nothing else in your wallet is touched.${cluster === 'devnet' ? ' (Devnet)' : ''}`,
      label: 'Burn it and get SOL back',
      links: { actions: [{ type: 'transaction', label: 'Burn it and get SOL back', href: `${origin}/api/actions/burn?mint=${mint}&cluster=${cluster}` }] },
    },
    { ...ACTION_HEADERS, 'X-Blockchain-Ids': CHAIN_IDS[cluster] },
  );
}

async function actionPost(url, req, res) {
  const mint = url.searchParams.get('mint');
  const cluster = clusterOf(url.searchParams.get('cluster'));
  const body = await readJson(req);
  if (!isValidAddress(mint || '') || !isValidAddress(body.account || '')) return send(res, 400, { message: 'Need a token mint and your wallet address.' }, ACTION_HEADERS);
  const out = await buildCleanup({ rpc: rpcs[cluster], owner: body.account, mint, simulate: false });
  if (!out.transactions.length) {
    const why = out.skipped[0]?.reason;
    return send(res, 422, { message: why ? `Cannot burn it: ${why}.` : 'This wallet does not hold that token.' }, ACTION_HEADERS);
  }
  const sol = out.transactions[0].reclaimLamports / 1e9;
  send(res, 200, { type: 'transaction', transaction: out.transactions[0].transaction, message: `Burned and closed. About ${sol.toFixed(5)} SOL comes back to you.` }, { ...ACTION_HEADERS, 'X-Blockchain-Ids': CHAIN_IDS[cluster] });
}

// ---------- static ----------
async function serveStatic(pathname, res) {
  if (pathname === '/vendor/web3.js') pathname = '/node_modules/@solana/web3.js/lib/index.iife.min.js';
  else pathname = `/public${pathname === '/' ? '/index.html' : pathname}`;
  const file = normalize(join(ROOT, pathname));
  if (!file.startsWith(ROOT)) return send(res, 403, 'Forbidden');
  try {
    const s = await stat(file);
    if (!s.isFile()) throw new Error('not a file');
    res.writeHead(200, { 'content-type': MIME[extname(file)] || 'application/octet-stream', 'cache-control': 'public, max-age=300' });
    res.end(await readFile(file));
  } catch {
    send(res, 404, 'Not found');
  }
}

const SAMPLE = new URL('./docs/sample-report.json', import.meta.url);

export const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const proto = req.headers['x-forwarded-proto'];
  if (proto) url.protocol = `${proto.split(',')[0]}:`;
  const p = url.pathname;
  try {
    if (req.method === 'OPTIONS') return send(res, 204, '', ACTION_HEADERS);
    if (p === '/actions.json') return send(res, 200, { rules: [{ pathPattern: '/api/actions/**', apiPath: '/api/actions/**' }] }, ACTION_HEADERS);
    if (p === '/api/actions/burn' && req.method === 'GET') return await actionGet(url, res);
    if (p === '/api/actions/burn' && req.method === 'POST') return await actionPost(url, req, res);

    if (p === '/api/health') return send(res, 200, { ok: true, coingecko: cg.plan });
    if (p === '/api/sample') {
      if (!existsSync(SAMPLE)) return send(res, 404, { error: 'No sample yet' });
      return send(res, 200, JSON.parse(readFileSync(SAMPLE, 'utf8')));
    }
    if (p === '/api/scan' && req.method === 'POST') {
      const { wallet, cluster } = await readJson(req);
      if (!isValidAddress(wallet || '')) return send(res, 400, { error: 'That is not a Solana wallet address.' });
      return send(res, 202, { id: startScan(wallet, clusterOf(cluster)) });
    }
    if (p.startsWith('/api/scan/') && req.method === 'GET') {
      const job = jobs.get(p.slice('/api/scan/'.length));
      if (!job) return send(res, 404, { error: 'Unknown scan' });
      return send(res, 200, { status: job.status, progress: job.progress, error: job.error, report: job.status === 'done' ? job.report : undefined, cached: !!job.cached });
    }
    if (p === '/api/cleanup' && req.method === 'POST') {
      const { wallet, cluster, accounts } = await readJson(req);
      if (!isValidAddress(wallet || '')) return send(res, 400, { error: 'Bad wallet address.' });
      if (!Array.isArray(accounts) || !accounts.length || accounts.length > 200 || !accounts.every(isValidAddress)) return send(res, 400, { error: 'Pick 1 to 200 token accounts.' });
      const out = await buildCleanup({ rpc: rpcs[clusterOf(cluster)], owner: wallet, accounts });
      cache.delete(`${clusterOf(cluster)}:${wallet}`);
      return send(res, 200, out);
    }
    if (p === '/api/accounts' && req.method === 'GET') {
      const wallet = url.searchParams.get('wallet');
      if (!isValidAddress(wallet || '')) return send(res, 400, { error: 'Bad wallet address.' });
      return send(res, 200, await getTokenAccounts(rpcs[clusterOf(url.searchParams.get('cluster'))], wallet));
    }
    if (req.method === 'GET') return await serveStatic(p, res);
    send(res, 405, 'Method not allowed');
  } catch (err) {
    send(res, err.status || 500, { error: String(err.message || err), message: String(err.message || err) }, p.startsWith('/api/actions') ? ACTION_HEADERS : {});
  }
});

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  server.listen(PORT, () => console.log(`Token Inbox on http://localhost:${PORT} (CoinGecko: ${cg.plan})`));
}

const $ = (s) => document.querySelector(s);
const web3 = window.solanaWeb3;
const RPC = { mainnet: 'https://api.mainnet-beta.solana.com', devnet: 'https://api.devnet.solana.com' };

const state = { cluster: 'mainnet', report: null, tab: null, selected: new Set(), provider: null, pubkey: null };

const GROUPS = [
  { id: 'attention', label: 'Needs attention', verdicts: ['lure', 'fake', 'trap'] },
  { id: 'junk', label: 'Junk', verdicts: ['junk', 'dead'] },
  { id: 'value', label: 'Worth something', verdicts: ['gift', 'dust'] },
  { id: 'yours', label: 'Yours', verdicts: ['keep'] },
  { id: 'stuck', label: 'Frozen', verdicts: ['stuck'] },
  { id: 'empty', label: 'Empty accounts', verdicts: ['empty'] },
];
const TAG = { lure: 'Scam lure', fake: 'Fake copy', trap: 'Honeypot', junk: 'Junk', dead: 'Dead coin', empty: 'Empty', gift: 'Worth selling', keep: 'Yours', dust: 'Dust', stuck: 'Frozen' };

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const short = (a) => (a ? `${a.slice(0, 4)}…${a.slice(-4)}` : '');
const fmtUsd = (n) => (n == null ? 'no price' : n === 0 ? '$0' : n < 0.01 ? '<$0.01' : n < 1000 ? `$${n.toFixed(2)}` : `$${Math.round(n).toLocaleString('en-US')}`);
const fmtSol = (n) => `${n.toFixed(n < 0.01 ? 5 : 4)} SOL`;
const fmtAmt = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(2)}M` : n >= 1e3 ? n.toLocaleString('en-US', { maximumFractionDigits: 0 }) : n.toLocaleString('en-US', { maximumFractionDigits: 6 }));
const DOMAIN = /\b((?:https?:\/\/)?(?:www\.)?[a-z0-9-]{2,}\.[a-z]{2,10}(?:\/\S*)?)/gi;
// Show scam links as harmless text: rugs.fun -> rugs[.]fun
const defang = (s) => esc(s).replace(DOMAIN, (m) => `<span class="defang">${m.replace(/^https?:\/\//i, '').replace(/\./g, '[.]')}</span>`);

function ago(iso) {
  if (!iso) return 'arrival unknown';
  const d = (Date.now() - new Date(iso).getTime()) / 1000;
  if (d < 3600) return `${Math.max(1, Math.round(d / 60))} min ago`;
  if (d < 86400) return `${Math.round(d / 3600)} h ago`;
  if (d < 86400 * 60) return `${Math.round(d / 86400)} days ago`;
  return new Date(iso).toISOString().slice(0, 10);
}
const explorer = (kind, id) => `https://solscan.io/${kind}/${id}${state.cluster === 'devnet' ? '?cluster=devnet' : ''}`;

// ---------- network toggle ----------
document.querySelectorAll('.net button').forEach((b) =>
  b.addEventListener('click', () => {
    state.cluster = b.dataset.cluster;
    document.querySelectorAll('.net button').forEach((x) => x.classList.toggle('on', x === b));
  }),
);

// ---------- scanning ----------
$('#scan-form').addEventListener('submit', (e) => {
  e.preventDefault();
  scan($('#wallet').value.trim()).catch(err => console.error(err));
});
$('#load-sample').addEventListener('click', async (e) => {
  e.preventDefault();
  const r = await fetch('/api/sample');
  if (!r.ok) return showError('No example saved yet.');
  const report = await r.json();
  setCluster(report.cluster);
  $('#wallet').value = report.wallet;
  render(report, true);
});

function setCluster(c) {
  state.cluster = c;
  document.querySelectorAll('.net button').forEach((x) => x.classList.toggle('on', x.dataset.cluster === c));
}

function showError(msg) {
  const el = $('#error');
  el.textContent = msg;
  el.hidden = !msg;
}

async function scan(wallet) {
  showError('');
  $('#result').hidden = true;
  $('#dock').hidden = true;
  if (!wallet) return showError('Paste a wallet address first.');
  const start = await fetch('/api/scan', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ wallet, cluster: state.cluster }) });
  const sj = await start.json();
  if (!start.ok) return showError(sj.error || 'Could not start the scan.');
  $('#progress').hidden = false;
  for (;;) {
    const r = await (await fetch(`/api/scan/${encodeURIComponent(sj.id)}`)).json();
    if (r.status === 'done') {
      $('#progress').hidden = true;
      return render(r.report);
    }
    if (r.status === 'error' || r.error) {
      $('#progress').hidden = true;
      return showError(`Scan failed: ${r.error}`);
    }
    const p = r.progress || {};
    $('#progress-text').textContent = p.total > 1 ? `${p.step} (${p.done} of ${p.total})` : p.step || 'Working…';
    const stepIdx = ['Reading your token', 'Reading each', 'Asking CoinGecko', 'Finding out', 'Checking holders'].findIndex((s) => (p.step || '').startsWith(s));
    const frac = p.total > 1 ? p.done / p.total : 0;
    $('.bar i').style.width = `${Math.min(97, 5 + Math.max(0, stepIdx) * 18 + frac * 18)}%`;
    await new Promise((res) => setTimeout(res, 900));
  }
}

// ---------- rendering ----------
function render(report, isSample = false) {
  state.report = report;
  state.selected = new Set(report.items.filter((i) => i.suggestClean && i.verdict !== 'dead').map((i) => i.account));
  const t = report.totals;
  const c = report.counts;
  const bad = (c.lure || 0) + (c.fake || 0) + (c.trap || 0);
  const pre = report.items.filter((i) => state.selected.has(i.account));
  const preSol = pre.reduce((s, i) => s + i.reclaimSol, 0);
  $('#summary').innerHTML = `
    <p class="big">${t.unasked} token${t.unasked === 1 ? '' : 's'} arrived without you asking${bad ? `, and <b>${bad} ${bad === 1 ? 'is a trap' : 'are traps'}</b>` : ''}.</p>
    <p class="sub">${pre.length ? `Burning the junk and closing ${pre.length} account${pre.length === 1 ? '' : 's'} gives back <strong>${esc(fmtSol(preSol))}</strong> of rent.` : 'Nothing to clean up.'}
    ${t.giftsUsd >= 1 ? ` Tokens sent to you that you could sell: about <strong>${esc(fmtUsd(t.giftsUsd))}</strong>.` : ''}</p>
    <div class="stats">
      <div class="stat"><b>${c.lure || 0}</b><span>scam lures</span></div>
      <div class="stat"><b>${c.fake || 0}</b><span>fake copies</span></div>
      <div class="stat"><b>${(c.junk || 0) + (c.dead || 0)}</b><span>worthless</span></div>
      <div class="stat"><b>${c.empty || 0}</b><span>empty accounts</span></div>
    </div>
    <p class="meta">Wallet <code>${esc(report.wallet)}</code> on ${esc(report.cluster)}, ${t.accounts} token accounts.
    ${isSample ? `Saved example from ${esc(report.finishedAt.slice(0, 16).replace('T', ' '))} UTC. Paste it above to scan it live.` : `Scanned ${esc(report.finishedAt.slice(0, 16).replace('T', ' '))} UTC.`}
    ${t.untraced ? ` The newest ${t.traced} holdings were traced; ${t.untraced} more were not.` : ''}</p>`;
  const groups = GROUPS.map((g) => ({ ...g, n: report.items.filter((i) => g.verdicts.includes(i.verdict)).length })).filter((g) => g.n);
  state.tab = (groups.find((g) => g.id === 'attention') || groups.find((g) => g.id === 'junk') || groups[0] || {}).id;
  $('#tabs').innerHTML = [...groups.map((g) => `<button data-tab="${g.id}">${g.label} · ${g.n}</button>`), `<button data-tab="all">All · ${report.items.length}</button>`].join('');
  $('#tabs').querySelectorAll('button').forEach((b) => b.addEventListener('click', () => ((state.tab = b.dataset.tab), drawList())));
  $('#result').hidden = false;
  drawList();
  drawDock();
  $('#result').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function drawList() {
  document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === state.tab));
  const g = GROUPS.find((x) => x.id === state.tab);
  const items = state.report.items.filter((i) => !g || g.verdicts.includes(i.verdict));
  const shown = items.slice(0, 300);
  $('#list').innerHTML = shown.length ? shown.map(row).join('') + (items.length > shown.length ? `<li class="empty-list">${items.length - shown.length} more not shown.</li>` : '') : '<li class="empty-list">Nothing here.</li>';
  $('#list').querySelectorAll('input[type=checkbox]').forEach((cb) =>
    cb.addEventListener('change', () => {
      cb.checked ? state.selected.add(cb.value) : state.selected.delete(cb.value);
      drawDock();
    }),
  );
  $('#list').querySelectorAll('[data-blink]').forEach((a) => a.addEventListener('click', (e) => (e.preventDefault(), shareBlink(a.dataset.blink))));
}

function row(i) {
  const name = i.name || i.symbol || (i.isNft ? 'Unnamed collectible' : 'Unnamed token');
  const from = i.sender ? `From <code>${short(i.sender)}</code>` : i.asked ? 'You brought this in' : i.verdict === 'empty' ? 'Empty account' : 'Sender unknown';
  const reasons = [...i.reasons.map((r) => `<li>${defang(r)}</li>`), ...i.notes.map((n) => `<li class="note">${esc(n)}</li>`)].join('');
  const links = [
    i.originSignature ? `<a href="${explorer('tx', i.originSignature)}" target="_blank" rel="noopener">Arrival transaction</a>` : '',
    `<a href="${explorer('token', i.mint)}" target="_blank" rel="noopener">Token on Solscan</a>`,
    i.liquidityUsd != null ? `<a href="https://www.geckoterminal.com/solana/tokens/${i.mint}?utm_source=token-inbox&utm_medium=referral" target="_blank" rel="noopener">Market on CoinGecko</a>` : '',
    ['lure', 'fake', 'trap', 'junk'].includes(i.verdict) ? `<a href="#" data-blink="${i.mint}">Share a burn link (Blink)</a>` : '',
  ].filter(Boolean).join('');
  const av = i.image ? `<img src="${esc(i.image)}" alt="" loading="lazy" referrerpolicy="no-referrer" />` : esc((i.symbol || name || '?').replace(/[^a-z0-9]/gi, '').slice(0, 2).toUpperCase() || '?');
  return `<li class="row">
    <input type="checkbox" value="${i.account}" ${state.selected.has(i.account) ? 'checked' : ''} ${i.canClean ? '' : 'disabled'} aria-label="Select ${esc(name)}" />
    <div class="av">${av}</div>
    <div>
      <div class="from">${from} · ${ago(i.arrivedAt)}${i.sentToMany >= 5 ? ` · sent to ${i.sentToMany} wallets at once` : ''}</div>
      <div class="title">${esc(i.title)}</div>
      <div class="tname">${defang(name)}${i.symbol && i.symbol !== name ? ` (${defang(i.symbol)})` : ''}</div>
      <details><summary>Why? ${esc(i.action)}</summary><ul>${reasons}</ul><div class="links">${links}</div></details>
    </div>
    <div class="right">
      <span class="tag t-${i.verdict}">${TAG[i.verdict]}</span>
      <div class="val">${fmtUsd(i.valueUsd)}</div>
      <div class="small">${fmtAmt(i.amount)} ${i.symbol ? esc(i.symbol).slice(0, 10) : ''}</div>
      ${i.canClean ? `<div class="small">+${fmtSol(i.reclaimSol)} back</div>` : ''}
    </div>
  </li>`;
}

function drawDock() {
  const sel = state.report.items.filter((i) => state.selected.has(i.account));
  const sol = sel.reduce((s, i) => s + i.reclaimSol, 0);
  $('#dock').hidden = !state.report.items.some((i) => i.canClean);
  $('#dock-text').innerHTML = sel.length
    ? `Burn and close ${sel.length} token account${sel.length === 1 ? '' : 's'}: <strong>+${fmtSol(sol)}</strong> back<small>${state.pubkey === state.report.wallet ? 'Your wallet will ask you to approve.' : 'Connect the wallet that owns this address to do it.'}</small>`
    : 'Tick the tokens you want gone.';
  $('#clean').disabled = !sel.length;
}

// ---------- wallet ----------
function findProvider() {
  return window.phantom?.solana || window.solflare || window.backpack?.solana || window.solana || null;
}
$('#connect').addEventListener('click', connect);
async function connect() {
  const p = findProvider();
  if (!p) {
    openModal('<h3>No Solana wallet found</h3><p>Install Phantom, Solflare or Backpack in this browser, then come back. You can still scan any address without one.</p>');
    return false;
  }
  const r = await p.connect();
  state.provider = p;
  state.pubkey = (r?.publicKey || p.publicKey).toString();
  $('#connect').textContent = short(state.pubkey);
  if (!$('#wallet').value) $('#wallet').value = state.pubkey;
  if (state.report) drawDock();
  return true;
}

function openModal(html) {
  $('#modal-body').innerHTML = html;
  $('#modal').showModal();
}

$('#clean').addEventListener('click', async () => {
  const report = state.report;
  if (!state.pubkey && !(await connect())) return;
  if (state.pubkey !== report.wallet) {
    openModal(`<h3>That is not this wallet</h3><p>You are connected as <code>${short(state.pubkey)}</code>, but this inbox belongs to <code>${short(report.wallet)}</code>. Only the owner can burn its tokens.</p>`);
    return;
  }
  const accounts = [...state.selected];
  openModal(`<h3>Preparing ${accounts.length} burn${accounts.length === 1 ? '' : 's'}…</h3><p>Building and simulating the transactions on ${report.cluster}.</p>`);
  const r = await fetch('/api/cleanup', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ wallet: report.wallet, cluster: report.cluster, accounts }) });
  const plan = await r.json();
  if (!r.ok) return openModal(`<h3 class="bad">Could not prepare it</h3><p>${esc(plan.error)}</p>`);
  const conn = new web3.Connection(RPC[report.cluster], 'confirmed');
  const lines = [];
  const draw = (head) => openModal(`<h3>${head}</h3><ol>${lines.join('')}</ol>${plan.skipped.length ? `<p class="small">Skipped ${plan.skipped.length}: ${esc(plan.skipped.map((s) => s.reason).join(', '))}.</p>` : ''}`);
  let done = 0;
  for (const [k, t] of plan.transactions.entries()) {
    const label = `Transaction ${k + 1} of ${plan.transactions.length}: ${t.accounts.length} account${t.accounts.length === 1 ? '' : 's'}, +${fmtSol(t.reclaimLamports / 1e9)}`;
    if (t.simulation && !t.simulation.ok) {
      lines.push(`<li class="bad">${label}: simulation failed, not sent. ${esc(JSON.stringify(t.simulation.err))}</li>`);
      continue;
    }
    lines.push(`<li>${label}: waiting for your wallet…</li>`);
    draw('Approve in your wallet');
    try {
      const tx = web3.Transaction.from(Uint8Array.from(atob(t.transaction), (ch) => ch.charCodeAt(0)));
      const { blockhash, lastValidBlockHeight } = await conn.getLatestBlockhash('confirmed');
      tx.recentBlockhash = blockhash;
      const signed = await state.provider.signTransaction(tx);
      const sig = await conn.sendRawTransaction(signed.serialize());
      lines[lines.length - 1] = `<li>${label}: sent, confirming…</li>`;
      draw('Sending');
      await conn.confirmTransaction({ signature: sig, blockhash, lastValidBlockHeight }, 'confirmed');
      lines[lines.length - 1] = `<li class="ok">${label}: done. <a href="${explorer('tx', sig)}" target="_blank" rel="noopener">View on Solscan</a></li>`;
      done++;
    } catch (err) {
      lines[lines.length - 1] = `<li class="bad">${label}: ${esc(err.message || err)}</li>`;
    }
  }
  draw(done ? `Cleaned up. ${done} transaction${done === 1 ? '' : 's'} confirmed.` : 'Nothing was sent');
  if (done) scan(report.wallet);
});

function shareBlink(mint) {
  const action = `${location.origin}/api/actions/burn?mint=${mint}&cluster=${state.cluster}`;
  const url = `https://dial.to/?action=${encodeURIComponent(`solana-action:${action}`)}`;
  navigator.clipboard?.writeText(url).catch(() => {});
  openModal(`<h3>Burn link for everyone who got it</h3><p>Anyone who received this token can open the link, connect their wallet and burn it in one click. It is a Solana Action, so it also unfurls as a Blink on X.</p><p><input style="width:100%" readonly value="${esc(url)}" onclick="this.select()" /></p><p class="small">Copied to your clipboard. The Action endpoint: <code>${esc(action)}</code></p>`);
}

// Deep link: /?wallet=...&cluster=devnet
const qs = new URLSearchParams(location.search);
if (qs.get('cluster')) setCluster(qs.get('cluster') === 'devnet' ? 'devnet' : 'mainnet');
if (qs.get('wallet')) {
  $('#wallet').value = qs.get('wallet');
  scan(qs.get('wallet'));
}
// /?sample=1 opens the saved example; &open=N expands the first N rows (used for screenshots).
if (qs.get('sample')) {
  $('#load-sample').click();
  const n = Number(qs.get('open') || 0);
  if (n) setTimeout(() => document.querySelectorAll('#list details').forEach((d, k) => k < n && (d.open = true)), 400);
}

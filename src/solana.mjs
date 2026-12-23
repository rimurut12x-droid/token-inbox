// Read-only Solana RPC helpers: token accounts, mint details, token metadata,
// and "how did this token get here?" (the first transaction that touched the account).
import { PublicKey } from '@solana/web3.js';

export const TOKEN_PROGRAM = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA'; // NOSONAR
export const TOKEN_2022_PROGRAM = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb';
export const METADATA_PROGRAM = 'metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s';

export const CLUSTERS = {
  mainnet: process.env.SOLANA_RPC_URL || 'https://api.mainnet-beta.solana.com',
  devnet: process.env.SOLANA_DEVNET_RPC_URL || 'https://api.devnet.solana.com',
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function makeRpc(url, { fetchImpl = fetch, retries = 5 } = {}) {
  let id = 0;
  return async function rpc(method, params) {
    for (let attempt = 0; ; attempt++) {
      let res;
      try {
        res = await fetchImpl(url, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params }),
        });
      } catch (err) {
        if (attempt >= retries) throw err;
        await sleep(400 * 2 ** attempt);
        continue;
      }
      if (res.status === 429 || res.status >= 500) {
        if (attempt >= retries) throw new Error(`RPC ${method}: HTTP ${res.status}`);
        await sleep(500 * 2 ** attempt);
        continue;
      }
      const body = await res.json();
      if (body.error) {
        const msg = body.error.message || JSON.stringify(body.error);
        if (/rate|too many/i.test(msg) && attempt < retries) {
          await sleep(500 * 2 ** attempt);
          continue;
        }
        throw new Error(`RPC ${method}: ${msg}`);
      }
      return body.result;
    }
  };
}

export function isValidAddress(s) {
  try {
    const k = new PublicKey(s);
    return k.toBase58() === s;
  } catch {
    return false;
  }
}

/** All token accounts of a wallet across SPL Token and Token-2022. */
export async function getTokenAccounts(rpc, owner) {
  const out = [];
  for (const programId of [TOKEN_PROGRAM, TOKEN_2022_PROGRAM]) {
    const res = await rpc('getTokenAccountsByOwner', [owner, { programId }, { encoding: 'jsonParsed', commitment: 'confirmed' }]);
    for (const { pubkey, account } of res.value) {
      const info = account.data.parsed.info;
      out.push({
        account: pubkey,
        program: programId,
        mint: info.mint,
        amountRaw: info.tokenAmount.amount,
        decimals: info.tokenAmount.decimals,
        uiAmount: Number(info.tokenAmount.uiAmountString),
        state: info.state, // initialized | frozen
        lamports: account.lamports,
        delegate: info.delegate || null,
        withheld: (info.extensions || []).some((e) => e.extension === 'transferFeeAmount' && Number(e.state?.withheldAmount) > 0),
      });
    }
  }
  return out;
}

/** Mint details (authorities, Token-2022 extensions, embedded metadata) for many mints. */
export async function getMints(rpc, mints) {
  const out = new Map();
  for (let i = 0; i < mints.length; i += 100) {
    const chunk = mints.slice(i, i + 100);
    const res = await rpc('getMultipleAccounts', [chunk, { encoding: 'jsonParsed' }]);
    res.value.forEach((acc, j) => {
      const mint = chunk[j];
      if (!acc || !acc.data?.parsed) return out.set(mint, null);
      const info = acc.data.parsed.info;
      const ext = {};
      for (const e of info.extensions || []) ext[e.extension] = e.state ?? true;
      out.set(mint, {
        supply: info.supply,
        decimals: info.decimals,
        mintAuthority: info.mintAuthority || null,
        freezeAuthority: info.freezeAuthority || null,
        extensions: ext,
        metadata: ext.tokenMetadata ? { name: ext.tokenMetadata.name, symbol: ext.tokenMetadata.symbol, uri: ext.tokenMetadata.uri } : null,
      });
    });
  }
  return out;
}

export function metadataPda(mint) {
  return PublicKey.findProgramAddressSync(
    [Buffer.from('metadata'), new PublicKey(METADATA_PROGRAM).toBuffer(), new PublicKey(mint).toBuffer()],
    new PublicKey(METADATA_PROGRAM),
  )[0].toBase58();
}

/** Parse name, symbol, uri out of a Metaplex Token Metadata account. */
export function parseMetaplexMetadata(buf) {
  let o = 1 + 32 + 32;
  const str = () => {
    const len = buf.readUInt32LE(o);
    o += 4;
    const s = buf.subarray(o, o + len).toString('utf8');
    o += len;
    return s.replace(/\0/g, '').trim();
  };
  const name = str();
  const symbol = str();
  const uri = str();
  return { name, symbol, uri };
}

/** Metaplex metadata for mints that do not carry Token-2022 embedded metadata. */
export async function getMetaplexMetadata(rpc, mints) {
  const out = new Map();
  const pdas = mints.map(metadataPda);
  for (let i = 0; i < pdas.length; i += 100) {
    const chunk = pdas.slice(i, i + 100);
    const res = await rpc('getMultipleAccounts', [chunk, { encoding: 'base64' }]);
    res.value.forEach((acc, j) => {
      const mint = mints[i + j];
      if (!acc) return;
      try {
        out.set(mint, parseMetaplexMetadata(Buffer.from(acc.data[0], 'base64')));
      } catch {
        /* malformed metadata: ignore */
      }
    });
  }
  return out;
}

/**
 * Work out how a token account was first funded.
 * Looks at the oldest transaction touching the account and reports whether the
 * wallet itself signed it (the owner asked for it) or someone else did (it was sent).
 */
export async function getOrigin(rpc, { wallet, account, mint }, { maxPages = 3 } = {}) {
  let before;
  let oldest = null;
  let total = 0;
  for (let page = 0; page < maxPages; page++) {
    const sigs = await rpc('getSignaturesForAddress', [account, { limit: 1000, ...(before ? { before } : {}) }]);
    if (!sigs.length) break;
    total += sigs.length;
    oldest = sigs[sigs.length - 1];
    if (sigs.length < 1000) break;
    before = oldest.signature;
    if (page === maxPages - 1) return { known: false, busy: true, txCount: total };
  }
  if (!oldest) return { known: false, txCount: 0 };
  const tx = await rpc('getTransaction', [oldest.signature, { encoding: 'jsonParsed', maxSupportedTransactionVersion: 1 }]);
  if (!tx) return { known: false, txCount: total, signature: oldest.signature };
  return { ...describeOrigin(tx, { wallet, account, mint }), signature: oldest.signature, blockTime: oldest.blockTime ?? tx.blockTime, txCount: total };
}

/** Pure: describe a parsed first transaction from the point of view of `wallet`. */
export function describeOrigin(tx, { wallet, account, mint }) {
  const keys = tx.transaction.message.accountKeys.map((k) => (typeof k === 'string' ? { pubkey: k, signer: false } : k));
  const signers = keys.filter((k) => k.signer).map((k) => k.pubkey);
  const feePayer = keys[0]?.pubkey;
  const walletSigned = signers.includes(wallet);

  const all = [...tx.transaction.message.instructions];
  for (const inner of tx.meta?.innerInstructions || []) all.push(...inner.instructions);

  let how = 'unknown';
  let sender = null;
  const recipients = new Set();
  for (const ix of all) {
    const p = ix.parsed;
    if (!p || typeof p !== 'object') continue;
    const info = p.info || {};
    const isToken = ix.program === 'spl-token' || ix.program === 'spl-token-2022';
    if (isToken && (p.type === 'transfer' || p.type === 'transferChecked')) {
      if (!info.mint || info.mint === mint) recipients.add(info.destination);
      if (info.destination === account) {
        how = 'transfer';
        sender = info.authority || info.multisigAuthority || info.source;
      }
    } else if (isToken && (p.type === 'mintTo' || p.type === 'mintToChecked')) {
      if (info.mint === mint) recipients.add(info.account);
      if (info.account === account) {
        how = 'minted';
        sender = info.mintAuthority || info.multisigMintAuthority;
      }
    }
  }
  // Token accounts that received this same mint in that one transaction.
  const sentToMany = recipients.size;
  return {
    known: true,
    walletSigned,
    feePayer,
    signers,
    how,
    sender: sender || (walletSigned ? wallet : feePayer),
    sentToMany,
    failed: !!tx.meta?.err,
  };
}

export async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  });
  await Promise.all(workers);
  return out;
}

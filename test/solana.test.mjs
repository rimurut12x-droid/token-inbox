import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Keypair, Transaction } from '@solana/web3.js';
import { describeOrigin, parseMetaplexMetadata, isValidAddress, metadataPda, TOKEN_PROGRAM, TOKEN_2022_PROGRAM } from '../src/solana.mjs';
import { cleanupInstructions, cleanupBlocker } from '../src/cleanup.mjs';

const W = 'Wa11et1111111111111111111111111111111111111';

function tx({ signers, instructions, inner = [] }) {
  return {
    transaction: { message: { accountKeys: signers.map((s) => ({ pubkey: s, signer: true })).concat([{ pubkey: 'Other', signer: false }]), instructions } },
    meta: { err: null, innerInstructions: inner.length ? [{ index: 0, instructions: inner }] : [] },
  };
}
const transfer = (dest, mint = 'M') => ({ program: 'spl-token', parsed: { type: 'transferChecked', info: { destination: dest, mint, authority: 'Spammer', source: 'S' } } });

test('describeOrigin: spam batch sent by someone else', () => {
  const t = tx({ signers: ['Spammer'], instructions: [transfer('Acc'), transfer('B'), transfer('C'), transfer('D'), transfer('E'), transfer('F')] });
  const o = describeOrigin(t, { wallet: W, account: 'Acc', mint: 'M' });
  assert.equal(o.walletSigned, false);
  assert.equal(o.how, 'transfer');
  assert.equal(o.sender, 'Spammer');
  assert.equal(o.sentToMany, 6);
});

test('describeOrigin: a swap the wallet signed, transfer in inner instructions', () => {
  const t = tx({ signers: [W], instructions: [{ programId: 'JUP', data: 'x' }], inner: [transfer('Acc')] });
  const o = describeOrigin(t, { wallet: W, account: 'Acc', mint: 'M' });
  assert.equal(o.walletSigned, true);
  assert.equal(o.how, 'transfer');
});

test('describeOrigin: minted straight into the account', () => {
  const t = tx({ signers: ['Creator'], instructions: [{ program: 'spl-token-2022', parsed: { type: 'mintTo', info: { mint: 'M', account: 'Acc', mintAuthority: 'Creator' } } }] });
  const o = describeOrigin(t, { wallet: W, account: 'Acc', mint: 'M' });
  assert.equal(o.how, 'minted');
  assert.equal(o.sender, 'Creator');
});

test('parseMetaplexMetadata reads name, symbol, uri with padding', () => {
  const str = (s, pad) => {
    const b = Buffer.alloc(4 + pad);
    b.writeUInt32LE(pad, 0);
    Buffer.from(s).copy(b, 4);
    return b;
  };
  const buf = Buffer.concat([Buffer.from([4]), Buffer.alloc(64), str('Visit claim.xyz', 32), str('GIFT', 10), str('https://arweave.net/x', 200)]);
  assert.deepEqual(parseMetaplexMetadata(buf), { name: 'Visit claim.xyz', symbol: 'GIFT', uri: 'https://arweave.net/x' });
});

test('address validation and metadata PDA', () => {
  assert.ok(isValidAddress('EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'));
  assert.ok(!isValidAddress('not-an-address'));
  assert.ok(!isValidAddress(''));
  assert.equal(metadataPda('EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'), '5x38Kp4hvdomTCnCrAny4UtMUt5rQBdB6px2K1Ui45Wq');
});

test('cleanupInstructions: burn then close, both signed by the owner, rent to the owner', () => {
  const owner = Keypair.generate().publicKey.toBase58();
  const h = { account: Keypair.generate().publicKey.toBase58(), mint: Keypair.generate().publicKey.toBase58(), program: TOKEN_PROGRAM, amountRaw: '5000', decimals: 2 };
  const ixs = cleanupInstructions(owner, h);
  assert.equal(ixs.length, 2);
  assert.equal(ixs[0].data[0], 15); // BurnChecked
  assert.equal(ixs[1].data[0], 9); // CloseAccount
  assert.equal(ixs[1].keys[1].pubkey.toBase58(), owner); // rent destination
  assert.ok(ixs.every((ix) => ix.programId.toBase58() === TOKEN_PROGRAM));
  const t = new Transaction({ feePayer: ixs[0].keys[2].pubkey, recentBlockhash: '11111111111111111111111111111111' }).add(...ixs);
  assert.ok(t.serialize({ requireAllSignatures: false }).length < 1232);
});

test('cleanupInstructions: empty account only closes; Token-2022 uses its program', () => {
  const owner = Keypair.generate().publicKey.toBase58();
  const ixs = cleanupInstructions(owner, { account: owner, mint: owner, program: TOKEN_2022_PROGRAM, amountRaw: '0', decimals: 0 });
  assert.equal(ixs.length, 1);
  assert.equal(ixs[0].programId.toBase58(), TOKEN_2022_PROGRAM);
});

test('cleanupBlocker', () => {
  assert.equal(cleanupBlocker({ program: TOKEN_PROGRAM, state: 'frozen' }), 'frozen by its creator');
  assert.equal(cleanupBlocker({ program: TOKEN_2022_PROGRAM, state: 'initialized', withheld: true }), 'holds unclaimed transfer fees');
  assert.equal(cleanupBlocker({ program: 'Other', state: 'initialized' }), 'not a token account');
  assert.equal(cleanupBlocker({ program: TOKEN_PROGRAM, state: 'initialized' }), null);
});

# Token Inbox

**Tokens you never asked for, explained.**

Strangers drop tokens into Solana wallets every day. Some are ads for sites that
drain wallets. Some are fake copies of real coins. A few are worth real money.
Wallet apps show them all the same way: a name, a number, maybe a price.

Paste any Solana wallet into Token Inbox and every token gets a plain answer, like
a letter in an inbox: **who sent it, when, whether you asked for it, and what to do
about it**. Scam lures and fakes go to the top. One button burns the junk and
closes the empty accounts, so the rent SOL locked in them comes back to you.

![Inbox summary for the example wallet](docs/screenshot-summary.png)

Built for **Long Tail: a CoinGecko API hackathon on Solana**, Consumer Apps track.
Everything here was built from 1 Dec 2026.

## The example wallet

`97DNvZD5K4fY6NaZfz8D1pcHqjLuygimrpKsjx7BXh6H` is a public address picked from
recent Jupiter swap data for its mix of tokens. It has no link to this project.
Scan of 2026-12-03 05:45 UTC (`npm run scan -- 97DNv… mainnet`, saved in
[`docs/sample-report.json`](docs/sample-report.json)):

| | |
|---|---|
| Token accounts | 219 |
| Arrived without the owner signing | **31** |
| Scam lures (the token name is an ad for a website) | **2**: `rugs[.]fun`, `zackmorris[.]app` |
| Fake copies of a real coin | **3**: three different "TRUMP" tokens, none of them the real TRUMP mint |
| Worthless drops and dead coins | 26 |
| Empty accounts still holding rent | 180 |
| Clean-up | 207 accounts in 26 transactions, **+0.4222 SOL** back. All 26 pass simulation on mainnet ([`docs/mainnet-simulation.json`](docs/mainnet-simulation.json)) |

Some of what the inbox says about them:

- *ZACK Airdrop | zackmorris[.]app*: "You never signed for this. Someone else sent it
  to you. That one transaction dropped it on 8 wallets at once. That is a mass
  mailing, not a personal gift. Its name advertises a website… Do not open it."
- *OFFICIAL TRUMP*: "It calls itself TRUMP, but the real Official Trump on Solana is a
  different token (6p6x…GiPN, per CoinGecko). This one is a look-alike."
- *April Fools' Day*: "13,314 wallets hold it but only $103.42 is there to buy it.
  Most of them got it the way you did."
- *rugs[.]fun casino*: "Its creator froze your copy. You cannot sell, send, burn or
  close it." The inbox says so instead of offering a burn that would fail.

![Why a token is flagged](docs/screenshot-reasons.png)

## What it does

1. **Reads every token account** of the wallet, SPL Token and Token-2022, including
   empty ones.
2. **Finds how each token arrived.** For each account it reads the first
   transaction that touched it. If the wallet signed it, you asked for it (a swap, a
   buy, a claim). If someone else signed it, it was sent to you. It also counts how
   many wallets that same transaction hit, which separates mass drops from a friend
   sending you something.
3. **Reads the token's name** from Token-2022 metadata or Metaplex metadata, and
   flags names that advertise a website or promise free money. Links are shown
   defanged (`rugs[.]fun`) and are never clickable.
4. **Asks CoinGecko** whether the token has a market, how much liquidity is behind
   it, how many wallets hold it, and whether it is flagged as a honeypot.
5. **Spots fakes.** It checks the token's name and symbol against the real Solana
   mints of the top coins listed on CoinGecko. A token called TRUMP that is not the
   TRUMP mint, and is not a coin CoinGecko lists in its own right, is a look-alike.
6. **Gives a verdict in plain English:** scam lure, fake copy, honeypot, junk,
   dead coin, worth selling, yours, dust, frozen or empty.
7. **Cleans up.** Tick what you want gone. The server rebuilds every account from
   chain (nothing from the browser is trusted), builds `burnChecked` + `closeAccount`
   transactions, simulates them, and your own wallet (Phantom, Solflare, Backpack)
   signs. The rent goes back to the wallet.
8. **Burn links for everyone who got it (Solana Action / Blink).** Each lure has a
   shareable link. Anyone who received that token can open it, connect their
   wallet and burn their copy in one click.

## How CoinGecko API is used

CoinGecko data decides most verdicts:

| Endpoint | Used for |
|---|---|
| `GET /onchain/networks/solana/tokens/multi/{addresses}?include=top_pools` | Price, total liquidity, 24h volume, market cap, top pool and image for up to 30 tokens per call. No result means "no market". |
| `GET /onchain/networks/solana/tokens/{address}/info` | Holder count, top-10 holder share, honeypot flag, mint and freeze authority, GT score. This produces lines like "13,314 wallets hold it but only $103 is there to buy it". |
| `GET /coins/markets?category=solana-ecosystem` and `GET /coins/markets` | The top Solana-ecosystem coins and the top coins overall: the list of coins worth faking. |
| `GET /coins/list?include_platform=true` | The real Solana mint of each of those coins, used to tell the real TRUMP from a copy. Cached for a day. |
| `GET /onchain/networks/solana/tokens/multi/{mint}` (Action) | The token symbol in the Blink title. |

Set `CG_API_KEY` (with `CG_PLAN=pro` for the hackathon Analyst key or `demo` for a
Demo key). Without a key the app falls back to CoinGecko's public onchain API
(GeckoTerminal) and public `/coins` endpoints. Those work, only slower: the sample
scan above was made that way, with 34 CoinGecko calls. Data is attributed in the UI
next to where it is shown ("Data provided by CoinGecko").

## How Solana is used

- **Onchain reads** (`src/solana.mjs`): `getTokenAccountsByOwner` on both token
  programs, `getMultipleAccounts` for mints (authorities, Token-2022 extensions such
  as permanent delegate, transfer hook, non-transferable and embedded metadata) and
  Metaplex metadata PDAs, `getSignaturesForAddress` + `getTransaction` to find who
  sent each token and how many wallets the same transaction hit.
- **Transactions** (`src/cleanup.mjs`): `burnChecked` + `closeAccount` for SPL
  Token and Token-2022, batched 8 accounts per transaction, simulated with
  `simulateTransaction` before the wallet sees them, signed by the owner's
  wallet in the browser.
- **Solana Actions / Blinks** (`/actions.json`, `GET`/`POST /api/actions/burn?mint=…`):
  returns an unsigned burn-and-close transaction for whoever connects, following
  the Actions spec (CORS headers, `X-Action-Version`, `X-Blockchain-Ids`).
- **Devnet end to end**: `npm run e2e` drops a real lure on a test wallet, scans
  it, burns it through the Action endpoint and checks the account is gone. See
  [`docs/DEVNET-PROOF.md`](docs/DEVNET-PROOF.md).

## Run it

Requirements: Node 20 or newer.

```bash
git clone https://github.com/rimurut12x-droid/token-inbox
cd token-inbox
npm install
cp .env.example .env   # optional: add your CoinGecko key
npm start              # http://localhost:8787
```

Open the page, click **See an example wallet** for the saved scan, or paste any
wallet address. Switch to **Devnet** in the header to scan a devnet wallet.

Other commands:

```bash
npm test                                   # unit tests (classifier, origin parsing, metadata, transactions)
npm run scan -- <wallet> mainnet           # scan from the terminal
node scripts/simulate-cleanup.mjs docs/sample-report.json   # build + simulate the clean-up on mainnet, read-only
npm run e2e                                # devnet end to end (needs devnet SOL on the key it prints)
```

## Safety

- Read-only until you press burn. There is no key on the server. The server only
  builds unsigned transactions, and only for accounts the wallet owns on chain.
- A burn only touches your own token account. It never interacts with the scammer's
  program or website.
- It never asks for a seed phrase.
- Frozen accounts and Token-2022 accounts holding withheld fees cannot be closed, so
  they are marked as such and never offered.
- A token sent to you is not always spam: exchange withdrawals look the same. Tokens
  with a real market are shown as "worth selling", not junk, and nothing is burned
  unless you tick it.

## Limits

- Scans use one RPC call per token for history, so a wallet with hundreds of
  tokens takes a minute or two on public RPC. A private RPC URL in `.env` is faster.
  Wallets with more than 150 funded token accounts have only the first 150 traced.
- Compressed NFTs are not token accounts and are not shown.
- Lure detection reads the onchain name and symbol only. It does not fetch the
  off-chain metadata JSON, so it never loads a scammer's URL.

## Files

```
server.mjs            HTTP server: UI, scan jobs, clean-up, Solana Action
src/solana.mjs        RPC reads, metadata parsing, "how did this token arrive"
src/coingecko.mjs     CoinGecko client (pro, demo or public), rate-limited
src/classify.mjs      verdicts and plain-English reasons (pure, unit tested)
src/inbox.mjs         one wallet scan, end to end
src/cleanup.mjs       burn + close transactions, simulated
public/               the web app
scripts/              scan CLI, mainnet simulation, devnet end to end
docs/                 sample report, simulation, devnet proof, screenshots
```

## License

MIT. Data provided by [CoinGecko](https://www.coingecko.com?utm_source=token-inbox&utm_medium=referral).

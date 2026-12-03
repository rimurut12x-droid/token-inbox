# Submission draft: Long Tail, Consumer Apps with CoinGecko Data

Listing: https://superteam.fun/earn/listing/long-tail-consumer-apps-with-coingecko-data
Deadline: 2026-12-15 23:59:59 UTC. Winners announced 2026-12-22 12:00 UTC.

## Public GitHub repository
https://github.com/rimurut12x-droid/token-inbox

## Demo video (up to 3 minutes)
<YouTube unlisted link>

## Project name and one-line pitch
Token Inbox: tokens you never asked for, explained. Paste a Solana wallet and every token that landed in it gets a plain answer (scam lure, fake copy, junk, or worth selling), with who sent it, and one button burns the junk to get your rent SOL back.

## What role does CoinGecko API play in your project?
CoinGecko data decides most verdicts. For every token in the wallet, `onchain/networks/solana/tokens/multi` (with top_pools) tells us whether it has a market, its price, liquidity and top pool; no result means "nobody is buying it". `tokens/{address}/info` adds holder count, top-10 share and the honeypot flag. That gives lines like "13,314 wallets hold it but only $103 is there to buy it. Most of them got it the way you did." To catch fakes, `/coins/markets` (Solana ecosystem and overall top coins) plus `/coins/list?include_platform=true` give the real Solana mint of every well-known coin, so a token called TRUMP that is not the TRUMP mint is shown as a look-alike. In the example wallet that caught three fake TRUMPs. CoinGecko data is attributed in the UI wherever it is shown.

## How does your project use Solana?
Onchain reads: token accounts on SPL Token and Token-2022, mint authorities and Token-2022 extensions (permanent delegate, transfer hook, freeze), Token-2022 and Metaplex metadata, and the first transaction of every token account, to tell whether the owner signed for it or a stranger sent it, and how many wallets the same transaction hit. Clean-up: burnChecked + closeAccount transactions, simulated, then signed in the user's own wallet so the rent SOL comes back. Each lure also has a Solana Action / Blink so anyone who received it can burn their copy in one click. On mainnet, the example wallet's 207-account clean-up passes simulation in 26 transactions (+0.42 SOL). On devnet the full loop runs on chain: a real lure drop, detection, then a burn through the Action (docs/DEVNET-PROOF.md).

## Team members' X handles
<user fills in>

## Any feedback on building with CoinGecko API? (optional)
The onchain `tokens/multi` endpoint with `include=top_pools` is the workhorse: one call prices 30 tokens and says which ones have no market at all, which is exactly the signal a spam detector needs. `tokens/{address}/info` holder counts make "everyone got this" claims checkable. It would help to have a batch version of `tokens/{address}/info`, and a mint-to-coin-id lookup on the onchain side so look-alike detection does not need the full `/coins/list` download.

## Live app link
<deployed URL, or repo link if not deployed>

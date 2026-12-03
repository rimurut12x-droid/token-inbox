# Devnet proof

Run of `npm run e2e` on Solana devnet, 2026-12-03 06:11 UTC. Every step is a real transaction.

- Spammer key: `7zCPuZvBPZkzBokuc5zJk6At9XJTBGE8VTyugN6SETtK`
- Test wallet: `Eg9Hqdn1DvXzkHeVobfccGcaJ1X6xe6pwpKMp4Z8YHUj`

| # | Step | Transaction |
|---|---|---|
| 1 | Spammer creates the lure token (Token-2022 with on-chain name) | [4XBdG9mm…](https://solscan.io/tx/4XBdG9mmzeea1pGYXWT2GCZazto8qSSdskkV9Vm5YQh9G18VPNT9GJTqS7dtt745P5uPDeUcmgZjcrPA1zsNRsnz?cluster=devnet) |
| 2 | Spammer drops 500 CLAIM on the test wallet and 5 others in one transaction | [WYSnrL6E…](https://solscan.io/tx/WYSnrL6EqC9rATDX1GFgdgvuCrgWbrxpDJrAT2zUV94DSgD2HcT2ytGFJbUZTbt8Uby92xyjGvZvrN4ZL2gEt19?cluster=devnet) |
| 3 | Spammer creates a nameless junk token (SPL Token) | [2kbdPsCT…](https://solscan.io/tx/2kbdPsCTW4j94xfN3fjYgtydzQBWKsux26KMh1Z6Q2UnmCXCdZnfVTVci5Vk3RBurU3HLHKZRn6Z7wxGy8qLfaoM?cluster=devnet) |
| 4 | Spammer sends 42 junk tokens to the test wallet | [4H4oEdsW…](https://solscan.io/tx/4H4oEdsWpjsFZ8KXYxtZb28R2NMGsWXXb8MaiLBH4MicGa7tPJq1YaPxA7PWNeka7k2MhAwJzJH9e36yjg3AaURD?cluster=devnet) |
| 5 | A token the test wallet will buy | [oK5Q8VEw…](https://solscan.io/tx/oK5Q8VEwrqAh2KWrRcbgY8NdCVCQ793dF9NLTsx6Hdwv8UF1H2tX8yEikKYC9ZzyFyHTThVGVEyZdtvKQBFcJnR?cluster=devnet) |
| 6 | Test wallet buys 10 tokens (it signs and pays) | [2GF71E9k…](https://solscan.io/tx/2GF71E9kgZXWUef8aTYFWNFkSLGdcvHPAKSMeuTKFDtF9Mfo9znLEy9J4Auw1uj2sNViz4qH7AVFy2G5occZFAuk?cluster=devnet) |
| 7 | Token Inbox scan of the test wallet |  |
| 8 | Lure burned through the Solana Action endpoint, signed by the test wallet | [4iejCxjG…](https://solscan.io/tx/4iejCxjG9ifJHvcGLuhGMuYKUTHYr3z6n2nzyY7QGhCpdWF28gQU5xL9CfW8KLxQqwHcetmZEDa2bKAfJqCRu76D?cluster=devnet) |
| 9 | Junk burned through /api/cleanup (simulated first), signed by the test wallet | [3g7werNo…](https://solscan.io/tx/3g7werNox9GbBG8gmhBRR57t6T1Z6snFFLaeySe4g7JH6Q7sxx2h8Ng2z8D84xsHbf2oNDnbi4RpTrFh2Kyk76tc?cluster=devnet) |
| 10 | Verified: both accounts closed, bought token untouched, inbox clean |  |

## What Token Inbox said before the clean-up

**Claim 500 USDC at sol-rewards.xyz**: Scam lure. Do not visit the link.
- You never signed for this. The creator printed it straight into your wallet.
- That one transaction dropped it on 6 wallets at once. That is a mass mailing, not a personal gift.
- Its name advertises a website (sol-rewards.xyz). Scam drops use the token name as an ad to send you to a page that empties your wallet. Do not open it.
- No market check: CoinGecko covers mainnet tokens, and this is a devnet token.

**(no name)**: Worthless drop.
- You never signed for this. The creator printed it straight into your wallet.
- No market check: CoinGecko covers mainnet tokens, and this is a devnet token.

**(no name)**: Bought, now worth nothing.
- You signed the transaction that brought it in (a swap, buy or claim).
- No market check: CoinGecko covers mainnet tokens, and this is a devnet token.

**(no name)**: Bought, now worth nothing.
- You signed the transaction that brought it in (a swap, buy or claim).
- No market check: CoinGecko covers mainnet tokens, and this is a devnet token.

## After

Test wallet SOL 0.029982875 before the two burns, 0.0314947 after: +0.001512 SOL net of fees. Left in the inbox: unnamed (dead), unnamed (dead).

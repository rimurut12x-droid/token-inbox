# Demo plan (target 2:00, hard limit 3:00)

Style as in earlier entries: Remotion, bright paper look (Plus Jakarta Sans + Inter), ElevenLabs narration (voice "Matt - Deep Authoritative Narrator"), karaoke captions. Screen captures come from the running app (`npm start`) and Solscan devnet.

| Time | Picture | Narration |
|---|---|---|
| 0:00-0:12 | A wallet app list full of odd tokens, then a zoom on "ZACK Airdrop \| zackmorris.app" | "Open any active Solana wallet and you will find tokens you never bought. Some are ads for sites that drain wallets. Some are fakes. A few are worth money. Your wallet shows them all the same." |
| 0:12-0:25 | Token Inbox home, paste the example wallet, progress bar | "Token Inbox reads every token in a wallet and answers one question for each: did you ask for this?" |
| 0:25-0:50 | Summary card: 31 arrived uninvited, 5 are traps, 0.42 SOL back | "For this wallet: thirty-one tokens arrived without the owner signing. Two are scam lures, three are fake TRUMP coins, and closing the junk gives back 0.42 SOL." |
| 0:50-1:15 | Expand the zackmorris lure, then a fake TRUMP | "It reads the first transaction of every token: who sent it, and how many wallets got it in the same drop. CoinGecko data says whether anyone is buying it, how many wallets hold it, and which mint is the real TRUMP." |
| 1:15-1:40 | Devnet: test wallet inbox showing "Claim 500 USDC at sol-rewards[.]xyz", tick, Burn, wallet approval, Solscan tx | "On devnet we drop a real lure on a test wallet. The inbox flags it, and one signature burns it and closes the account. The rent comes back." |
| 1:40-1:52 | "Share a burn link" modal, Blink unfurl on dial.to | "Every lure gets a Blink, so anyone who got the same drop can burn it in one click." |
| 1:52-2:00 | Logo, repo URL, "Data provided by CoinGecko" | "Token Inbox. Tokens you never asked for, explained." |

Shots to record:
1. `http://localhost:8787/?sample=1&open=3`, scroll slowly through the list.
2. Devnet: after `npm run e2e` has set up keys, import the test wallet key from `.secrets/devnet-wallet.json` into a throwaway Phantom profile in devnet mode, run the setup part again, and record the burn in the browser. If that is too fiddly, use the Solscan pages of the signatures in `docs/DEVNET-PROOF.md`.
3. dial.to rendering `solana-action:<deployed-url>/api/actions/burn?mint=...&cluster=devnet` (needs a public HTTPS deployment).

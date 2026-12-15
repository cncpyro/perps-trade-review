# Perps Trade Review

Review a finalized Jupiter Perps increase against the SOL spot market at execution time. See what stop-loss and take-profit coverage is verifiable now from finalized position and request accounts.

[Live demo](https://perps-trade-review.twinklingray3.chatgpt.site/) · [42-second walkthrough](https://youtu.be/8ZJThMnyZro)

## Run locally

1. Install Node.js 22 or later.
2. Optionally copy `.env.example` to `.env` and set your own CoinGecko Analyst or compatible Pro key.
3. Run `npm run dev` and open `http://127.0.0.1:4191`. The public example loads by default. To review another trade, paste a finalized Jupiter SOL increase signature.
4. Run `npm test` and `npm run verify:live` for deterministic tests and the real example.

The server falls back to GeckoTerminal by CoinGecko when the Analyst or Pro endpoint is unavailable. The demo labels the provider for each response. There are no install-time dependencies.

## How CoinGecko API is used

The server queries one-minute OHLCV for Orca's SOL/USDC pool. It aligns the window to the transaction block time and separates the execution minute from the preceding 15 minutes. The table shows the source timestamps and preserves gaps. The last completed minute is independent of activity after the fill. The execution-minute range may include subsequent prints. Spot candles provide market context and do not establish exact Jupiter fill slippage.

The key stays on the server. The route accepts a completed UTC minute within the last 30 days and calls only the fixed reference pool.

## How Solana is used

The browser verifies a finalized transaction, matches the executed increase to the actual SOL position, and shows the block time and transaction link. When PublicNode lacks the older example, the browser labels it **Recorded example** and decodes only that signature's finalized Jupiter instructions from `dist/sample.json`. Current positions and exit requests still come from live account reads. The CLI verification checks the actual transaction using Solana's mainnet RPC as a fallback, independent of the recorded example. A different position in the same transaction cannot supply the market identity. It reads current positions and exit requests from finalized Jupiter program accounts and reports unavailable evidence as unverified.

## What was built for Long Tail

The earlier Perps Order Monitor supplied the Jupiter decoder and reconciliation logic. Long Tail adds executed-market matching, a timestamped CoinGecko market window, a market and protection report, and a new live sample. The backend, frontend, comparison rules, and tests were built during the hackathon.

## Screenshots

![Live trade review and current exit evidence](docs/live-review.png)

![Spot candles and the source timestamp table](docs/market-evidence.png)

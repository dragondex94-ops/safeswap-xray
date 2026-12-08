# SafeSwap X-Ray

**Pre-swap Solana token security scanner, batch wallet portfolio X-Ray, live whale trade feed, protected Jupiter swaps, and shareable Solana Blinks.**

Built for the **Long Tail Hackathon: Consumer Apps with CoinGecko Data**.

---

## Key Features
- **Instant Pre-Swap Token X-Ray:** Paste any Solana mint address (or pick from live trending Solana pools) to inspect liquidity depth, pool age, mint/freeze authority, top-10 holder concentration, 1-hour buy/sell pressure, and 24-hour OHLCV price action.
- **Wallet Portfolio X-Ray:** Connect a wallet or paste any Solana address to batch-scan all SPL tokens in one CoinGecko Multi-Token API call, surfacing low-liquidity or unverified holdings.
- **Live Pool Trades & Whale Flow:** Streams recent DEX trades from CoinGecko Onchain API with whale highlights (`>= $1,000`) and direct Solscan TX links.
- **Protected Mainnet Jupiter Swaps & Shareable PNG Card:** Locks high-risk tokens behind an explicit confirmation gate, executes Jupiter V1 swaps via browser/Seeker wallet, and exports a `1200x630` PNG report card.
- **Shareable Solana Blinks (`/api/actions/[mint]`):** Generates a live Solana Action Blink URL (`dial.to`) for any scanned token.

---

## CoinGecko API Integration
- **Serverless Proxy Security:** All CoinGecko requests run strictly server-side in Next.js App Router API routes (`/api/xray/scan`, `/api/xray/trending`, `/api/xray/trades`, `/api/xray/wallet`, `/api/actions/[mint]`) with `20s–60s` caching—no API keys are ever exposed to the client.
- **Endpoints Used:**
  - `/onchain/networks/solana/tokens/{address}/info`
  - `/onchain/networks/solana/tokens/{address}/pools`
  - `/onchain/networks/solana/tokens/multi/{addresses}`
  - `/onchain/networks/solana/pools/{pool_address}/ohlcv/hour`
  - `/onchain/networks/solana/pools/{pool_address}/trades`
  - `/onchain/networks/solana/trending_pools`
  - `/onchain/search/pools`

---

## Local Setup & Vercel Deployment

```bash
npm install
cp .env.example .env.local
# Add your COINGECKO_API_KEY and COINGECKO_TIER=pro in .env.local
npm run dev
```

Deploy to Vercel and set `COINGECKO_API_KEY` + `COINGECKO_TIER=pro` in **Project Settings → Environment Variables**.

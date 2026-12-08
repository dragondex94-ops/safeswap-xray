import { NextRequest, NextResponse } from 'next/server';
import { cgFetch, isSolanaAddress } from '@/lib/coingecko';

const TOKEN_PROGRAM_ID = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
const SOLANA_RPC = 'https://api.mainnet-beta.solana.com';

export interface WalletHolding {
  mint: string;
  symbol: string;
  name: string;
  amount: number;
  priceUsd: number;
  valueUsd: number;
  liquidityUsd: number;
  status: 'SAFE' | 'LOW LIQ' | 'UNVERIFIED';
}

export async function GET(req: NextRequest) {
  try {
    const address = (req.nextUrl.searchParams.get('address') || '').trim();
    if (!isSolanaAddress(address)) {
      return NextResponse.json(
        { ok: false, error: 'Invalid Solana wallet address' },
        { status: 400 },
      );
    }

    const [balRes, tokRes] = await Promise.all([
      fetch(SOLANA_RPC, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'getBalance',
          params: [address],
        }),
      }).then((r) => r.json()),
      fetch(SOLANA_RPC, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 2,
          method: 'getParsedTokenAccountsByOwner',
          params: [
            address,
            { programId: TOKEN_PROGRAM_ID },
            { encoding: 'jsonParsed' },
          ],
        }),
      }).then((r) => r.json()),
    ]);

    const solBalance = Number(balRes?.result?.value || 0) / 1e9;
    const rawAccounts: Array<{
      account?: {
        data?: {
          parsed?: {
            info?: {
              mint?: string;
              tokenAmount?: { uiAmount?: number };
            };
          };
        };
      };
    }> = tokRes?.result?.value || [];

    const nonZero = rawAccounts
      .map((acc) => {
        const info = acc.account?.data?.parsed?.info;
        return {
          mint: String(info?.mint || ''),
          amount: Number(info?.tokenAmount?.uiAmount || 0),
        };
      })
      .filter((x) => x.mint && x.amount > 0)
      .slice(0, 20);

    let holdings: WalletHolding[] = [];
    if (nonZero.length > 0) {
      const mintList = nonZero.map((x) => x.mint).join(',');
      try {
        const multiJson = await cgFetch(
          `/onchain/networks/solana/tokens/multi/${encodeURIComponent(mintList)}`,
          30,
        );
        const cgTokens: Array<{
          attributes?: {
            address?: string;
            symbol?: string;
            name?: string;
            price_usd?: string;
            total_reserve_in_usd?: string;
          };
        }> = multiJson?.data || [];

        holdings = nonZero.map((item) => {
          const match = cgTokens.find(
            (t) => t.attributes?.address === item.mint,
          )?.attributes;
          const priceUsd = Number(match?.price_usd || 0);
          const liquidityUsd = Number(match?.total_reserve_in_usd || 0);
          const valueUsd = item.amount * priceUsd;
          let status: WalletHolding['status'] = 'UNVERIFIED';
          if (match) {
            status = liquidityUsd >= 25_000 ? 'SAFE' : 'LOW LIQ';
          }
          return {
            mint: item.mint,
            symbol: String(match?.symbol || item.mint.slice(0, 4)).toUpperCase(),
            name: String(match?.name || 'Unknown SPL Token'),
            amount: item.amount,
            priceUsd,
            valueUsd,
            liquidityUsd,
            status,
          };
        });
        holdings.sort((a, b) => b.valueUsd - a.valueUsd);
      } catch {
        holdings = nonZero.map((item) => ({
          mint: item.mint,
          symbol: item.mint.slice(0, 4).toUpperCase(),
          name: 'SPL Token',
          amount: item.amount,
          priceUsd: 0,
          valueUsd: 0,
          liquidityUsd: 0,
          status: 'UNVERIFIED',
        }));
      }
    }

    const totalTokensUsd = holdings.reduce((sum, h) => sum + h.valueUsd, 0);
    const flaggedCount = holdings.filter((h) => h.status !== 'SAFE').length;

    return NextResponse.json({
      ok: true,
      address,
      solBalance,
      totalTokensUsd,
      flaggedCount,
      holdings,
      attribution: 'Powered by CoinGecko',
    });
  } catch (error) {
    return NextResponse.json(
      { ok: false, error: (error as Error).message || 'Wallet scan failed' },
      { status: 500 },
    );
  }
}

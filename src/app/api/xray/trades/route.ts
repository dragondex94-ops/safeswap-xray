import { NextRequest, NextResponse } from 'next/server';
import { cgFetch } from '@/lib/coingecko';

export interface PoolTrade {
  txHash: string;
  kind: 'buy' | 'sell';
  volumeUsd: number;
  priceUsd: number;
  timestamp: string;
  isWhale: boolean;
}

export async function GET(req: NextRequest) {
  try {
    const pool = req.nextUrl.searchParams.get('pool');
    if (!pool) {
      return NextResponse.json({ ok: true, trades: [] });
    }
    const json = await cgFetch(
      `/onchain/networks/solana/pools/${encodeURIComponent(pool)}/trades`,
      20,
    );
    const raw = Array.isArray(json?.data) ? json.data.slice(0, 12) : [];
    const trades: PoolTrade[] = raw.map(
      (item: {
        attributes?: {
          tx_hash?: string;
          kind?: string;
          volume_in_usd?: string;
          price_to_in_usd?: string;
          price_from_in_usd?: string;
          block_timestamp?: string;
        };
      }) => {
        const a = item.attributes || {};
        const vol = Number(a.volume_in_usd || 0);
        const kind = String(a.kind || 'buy').toLowerCase() === 'sell' ? 'sell' : 'buy';
        const price = Number(
          kind === 'buy' ? a.price_to_in_usd || a.price_from_in_usd || 0 : a.price_from_in_usd || a.price_to_in_usd || 0,
        );
        return {
          txHash: String(a.tx_hash || ''),
          kind,
          volumeUsd: vol,
          priceUsd: price,
          timestamp: String(a.block_timestamp || ''),
          isWhale: vol >= 1000,
        };
      },
    );
    return NextResponse.json({ ok: true, trades, attribution: 'Powered by CoinGecko' });
  } catch (error) {
    return NextResponse.json(
      { ok: false, trades: [], error: (error as Error).message },
      { status: 500 },
    );
  }
}

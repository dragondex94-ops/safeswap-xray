import { NextResponse } from 'next/server';
import { cgFetch } from '@/lib/coingecko';

export async function GET() {
  try {
    const json = await cgFetch(
      '/onchain/networks/solana/trending_pools?include=base_token&duration=24h&page=1',
      60,
    );
    const included: Array<{ id: string; attributes?: { address?: string; symbol?: string; name?: string } }> =
      json?.included || [];
    const pools = (json?.data || []).slice(0, 8);

    const items = pools
      .map((p: { attributes?: { base_token_price_usd?: string; reserve_in_usd?: string; price_change_percentage?: { h24?: string } }; relationships?: { base_token?: { data?: { id?: string } } } }) => {
        const baseId = p.relationships?.base_token?.data?.id || '';
        const tokenObj = included.find((inc) => inc.id === baseId);
        const address = tokenObj?.attributes?.address || baseId.replace('solana_', '');
        return {
          address,
          symbol: (tokenObj?.attributes?.symbol || 'TKN').toUpperCase(),
          name: tokenObj?.attributes?.name || 'Solana Pool',
          priceUsd: Number(p.attributes?.base_token_price_usd || 0),
          liquidityUsd: Number(p.attributes?.reserve_in_usd || 0),
          change24h: Number(p.attributes?.price_change_percentage?.h24 || 0),
        };
      })
      .filter((x: { address: string }) => x.address && x.address.length >= 32);

    return NextResponse.json({ ok: true, items, attribution: 'Powered by CoinGecko' });
  } catch (error) {
    return NextResponse.json(
      { ok: false, items: [], error: (error as Error).message },
      { status: 500 },
    );
  }
}

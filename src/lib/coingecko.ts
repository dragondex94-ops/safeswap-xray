export interface XRayReport {
  address: string;
  symbol: string;
  name: string;
  imageUrl: string | null;
  decimals: number;
  priceUsd: number;
  change24h: number;
  volume24hUsd: number;
  liquidityUsd: number;
  poolAddress: string | null;
  poolDex: string;
  poolAgeLabel: string;
  poolAgeDays: number;
  mintAuthority: string;
  freezeAuthority: string;
  isHoneypot: string;
  holdersCount: number | null;
  top10Pct: number | null;
  buys1h: number;
  sells1h: number;
  buyPressurePct: number;
  score: number;
  riskLevel: 'LOW RISK' | 'CAUTION' | 'HIGH RISK';
  verdict: string;
  flags: string[];
  sparkline: number[];
  attribution: string;
}

export const KNOWN_SOLANA_MINTS: Record<string, string> = {
  JUP: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN',
  BONK: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263',
  RAY: '4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R',
  WIF: 'EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm',
  PYTH: 'HZ1JovNiVvGrGNiiYvEozEVgZ58xaU3RKwX8eACQBCt3',
  JTO: 'jtojtomepa8beP8AuQc6eXt5FriJwfFMwQx2v2f9mCL',
  RENDER: 'rndrizKT3MK1iimdxRdWabcF7Zg7AR5T4nud4EkHBof',
  USDC: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
};

export function isSolanaAddress(value: string): boolean {
  return /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(value.trim());
}

function getBaseConfig() {
  const apiKey = process.env.COINGECKO_API_KEY || '';
  const tier = (process.env.COINGECKO_TIER || 'pro').toLowerCase();
  const isPro = tier === 'pro' || tier === 'analyst';
  const baseUrl = isPro
    ? 'https://pro-api.coingecko.com/api/v3'
    : 'https://api.coingecko.com/api/v3';
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (apiKey) {
    headers[isPro ? 'x-cg-pro-api-key' : 'x-cg-demo-api-key'] = apiKey;
  }
  return { baseUrl, headers };
}

export async function cgFetch(path: string, revalidate = 30) {
  const { baseUrl, headers } = getBaseConfig();
  const res = await fetch(`${baseUrl}${path}`, {
    headers,
    next: { revalidate },
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`CoinGecko API ${res.status}: ${text.slice(0, 160)}`);
  }
  return res.json();
}

export async function resolveQueryToMint(rawQuery: string): Promise<string> {
  const q = rawQuery.trim();
  if (!q) return KNOWN_SOLANA_MINTS.JUP;
  if (isSolanaAddress(q)) return q;
  const upper = q.toUpperCase();
  if (KNOWN_SOLANA_MINTS[upper]) return KNOWN_SOLANA_MINTS[upper];

  const searchJson = await cgFetch(
    `/onchain/search/pools?query=${encodeURIComponent(q)}&network=solana&include=base_token`,
    60,
  );
  const firstPool = searchJson?.data?.[0];
  const baseTokenId: string | undefined = firstPool?.relationships?.base_token?.data?.id;
  if (baseTokenId && baseTokenId.startsWith('solana_')) {
    return baseTokenId.replace('solana_', '');
  }
  throw new Error(`No Solana token found on CoinGecko for "${q}"`);
}

function formatAge(createdAt?: string | null): { label: string; days: number } {
  if (!createdAt) return { label: 'Unknown age', days: 0 };
  const diffMs = Date.now() - new Date(createdAt).getTime();
  if (Number.isNaN(diffMs) || diffMs < 0) return { label: 'New pool', days: 0 };
  const hours = Math.floor(diffMs / 3_600_000);
  const days = Math.floor(hours / 24);
  if (days >= 1) return { label: `${days} day${days === 1 ? '' : 's'}`, days };
  return { label: `${Math.max(1, hours)} hour${hours === 1 ? '' : 's'}`, days: 0 };
}

export async function buildXRayReport(mintAddress: string): Promise<XRayReport> {
  const [infoRes, poolsRes] = await Promise.allSettled([
    cgFetch(`/onchain/networks/solana/tokens/${mintAddress}/info`, 60),
    cgFetch(
      `/onchain/networks/solana/tokens/${mintAddress}/pools?include=dex&page=1`,
      30,
    ),
  ]);

  const infoAttr =
    infoRes.status === 'fulfilled' ? infoRes.value?.data?.attributes || {} : {};
  const poolsData = poolsRes.status === 'fulfilled' ? poolsRes.value?.data || [] : [];
  const included = poolsRes.status === 'fulfilled' ? poolsRes.value?.included || [] : [];

  if (!infoAttr.symbol && poolsData.length === 0) {
    throw new Error('Token not indexed on CoinGecko Solana Onchain API');
  }

  const topPool = poolsData[0]?.attributes || {};
  const poolAddress: string | null = topPool.address || null;
  const dexId: string | undefined = poolsData[0]?.relationships?.dex?.data?.id;
  const dexObj = included.find((x: { id: string }) => x.id === dexId);
  const poolDex: string = dexObj?.attributes?.name || 'Solana DEX';

  let sparkline: number[] = [];
  if (poolAddress) {
    try {
      const ohlcvJson = await cgFetch(
        `/onchain/networks/solana/pools/${poolAddress}/ohlcv/hour?aggregate=1&limit=24`,
        60,
      );
      const list: number[][] = ohlcvJson?.data?.attributes?.ohlcv_list || [];
      sparkline = list
        .slice()
        .reverse()
        .map((row) => Number(row[4]))
        .filter((n) => !Number.isNaN(n) && n > 0);
    } catch {
      sparkline = [];
    }
  }

  const liquidityUsd = Number(topPool.reserve_in_usd || 0);
  const volume24hUsd = Number(topPool.volume_usd?.h24 || 0);
  const priceUsd = Number(topPool.token_price_usd || topPool.base_token_price_usd || 0);
  const change24h = Number(topPool.price_change_percentage?.h24 || 0);
  const { label: poolAgeLabel, days: poolAgeDays } = formatAge(topPool.pool_created_at);

  const mintAuthority = String(infoAttr.mint_authority || 'unknown').toLowerCase();
  const freezeAuthority = String(infoAttr.freeze_authority || 'unknown').toLowerCase();
  const isHoneypot = String(infoAttr.is_honeypot || 'unknown').toLowerCase();
  const holdersCount =
    infoAttr.holders?.count !== undefined ? Number(infoAttr.holders.count) : null;
  const top10Raw = infoAttr.holders?.distribution_percentage?.top_10;
  const top10Pct = top10Raw !== undefined && top10Raw !== null ? Number(top10Raw) : null;

  const buys1h = Number(topPool.transactions?.h1?.buys || 0);
  const sells1h = Number(topPool.transactions?.h1?.sells || 0);
  const totalTx1h = buys1h + sells1h;
  const buyPressurePct = totalTx1h > 0 ? Math.round((buys1h / totalTx1h) * 100) : 50;

  // Deterministic Safety Score (0-100)
  let score = 100;
  const flags: string[] = [];

  if (mintAuthority === 'yes') {
    score -= 35;
    flags.push('Mint authority is still active (supply can be inflated)');
  }
  if (freezeAuthority === 'yes') {
    score -= 25;
    flags.push('Freeze authority is active (wallets can be frozen)');
  }
  if (isHoneypot === 'yes') {
    score -= 45;
    flags.push('Honeypot behavior detected');
  }

  if (liquidityUsd < 10_000) {
    score -= 30;
    flags.push('Very shallow liquidity (< $10K)');
  } else if (liquidityUsd < 50_000) {
    score -= 15;
    flags.push('Low liquidity (< $50K)');
  } else if (liquidityUsd < 250_000) {
    score -= 5;
  }

  if (poolAgeDays < 1) {
    score -= 15;
    flags.push('Newly created pool (< 24h old)');
  } else if (poolAgeDays < 7) {
    score -= 7;
    flags.push('Young pool (< 7 days old)');
  }

  if (top10Pct !== null) {
    if (top10Pct >= 60) {
      score -= 25;
      flags.push(`High whale concentration (top-10 hold ${top10Pct.toFixed(1)}%)`);
    } else if (top10Pct >= 35) {
      score -= 10;
      flags.push(`Moderate concentration (top-10 hold ${top10Pct.toFixed(1)}%)`);
    }
  }

  if (totalTx1h >= 10 && buyPressurePct < 30) {
    score -= 12;
    flags.push(`Heavy 1h sell pressure (${100 - buyPressurePct}% sells)`);
  }

  score = Math.max(5, Math.min(99, Math.round(score)));

  let riskLevel: XRayReport['riskLevel'] = 'LOW RISK';
  if (score < 45 || mintAuthority === 'yes' || isHoneypot === 'yes') {
    riskLevel = 'HIGH RISK';
  } else if (score < 75) {
    riskLevel = 'CAUTION';
  }

  const verdict =
    flags.length === 0
      ? `Healthy liquidity ($${Math.round(liquidityUsd).toLocaleString('en-US')}), mint and freeze authorities are revoked, and holder distribution looks balanced.`
      : flags.join(' • ');

  return {
    address: mintAddress,
    symbol: String(infoAttr.symbol || 'TOKEN').toUpperCase(),
    name: String(infoAttr.name || 'Solana Token'),
    imageUrl: infoAttr.image_url || null,
    decimals: Number(infoAttr.decimals ?? 6),
    priceUsd,
    change24h,
    volume24hUsd,
    liquidityUsd,
    poolAddress,
    poolDex,
    poolAgeLabel,
    poolAgeDays,
    mintAuthority,
    freezeAuthority,
    isHoneypot,
    holdersCount,
    top10Pct,
    buys1h,
    sells1h,
    buyPressurePct,
    score,
    riskLevel,
    verdict,
    flags,
    sparkline: sparkline.length >= 2 ? sparkline : [priceUsd || 1, priceUsd || 1],
    attribution: 'Powered by CoinGecko',
  };
}

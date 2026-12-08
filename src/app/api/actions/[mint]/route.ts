import { NextRequest, NextResponse } from 'next/server';
import { buildXRayReport, resolveQueryToMint } from '@/lib/coingecko';

const SOL_MINT = 'So11111111111111111111111111111111111111112';
const BLINK_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, Accept-Encoding',
  'X-Action-Version': '2.1.3',
  'X-Blockchain-Ids': 'solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp',
};

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: BLINK_HEADERS });
}

export async function GET(
  req: NextRequest,
  context: { params: { mint: string } },
) {
  try {
    const mint = await resolveQueryToMint(context.params.mint);
    const report = await buildXRayReport(mint);
    const origin = req.nextUrl.origin;

    const payload = {
      type: 'action',
      icon: report.imageUrl || `${origin}/favicon.ico`,
      title: `SafeSwap X-Ray: ${report.symbol} (${report.score}/100 • ${report.riskLevel})`,
      description: `Liq: $${Math.round(report.liquidityUsd).toLocaleString('en-US')} | Mint: ${report.mintAuthority} | 1H Buys: ${report.buyPressurePct}% | Powered by CoinGecko`,
      label: `Swap ${report.symbol}`,
      links: {
        actions: [0.05, 0.1, 0.25].map((sol) => ({
          label: `Swap ${sol} SOL → ${report.symbol}`,
          href: `${origin}/api/actions/${mint}?amount=${sol}`,
        })),
      },
    };

    return NextResponse.json(payload, { headers: BLINK_HEADERS });
  } catch (error) {
    return NextResponse.json(
      { message: (error as Error).message || 'Unable to load token action' },
      { status: 400, headers: BLINK_HEADERS },
    );
  }
}

export async function POST(
  req: NextRequest,
  context: { params: { mint: string } },
) {
  try {
    const body = await req.json();
    const account: string | undefined = body?.account;
    if (!account) {
      return NextResponse.json(
        { message: 'Missing wallet account' },
        { status: 400, headers: BLINK_HEADERS },
      );
    }

    const mint = await resolveQueryToMint(context.params.mint);
    const solAmt = Number(req.nextUrl.searchParams.get('amount') || '0.05');
    const lamports = Math.max(1_000_000, Math.round(solAmt * 1e9));

    const quoteUrl = `https://api.jup.ag/swap/v1/quote?inputMint=${SOL_MINT}&outputMint=${mint}&amount=${lamports}&slippageBps=100`;
    const quoteRes = await fetch(quoteUrl);
    const quote = await quoteRes.json();
    if (!quoteRes.ok || !quote?.outAmount) {
      throw new Error('No Jupiter route available for this token');
    }

    const swapRes = await fetch('https://api.jup.ag/swap/v1/swap', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        quoteResponse: quote,
        userPublicKey: account,
        wrapAndUnwrapSol: true,
        dynamicComputeUnitLimit: true,
        prioritizationFeeLamports: 'auto',
      }),
    });
    const swapJson = await swapRes.json();
    if (!swapRes.ok || !swapJson?.swapTransaction) {
      throw new Error(swapJson?.error || 'Failed to build Jupiter swap transaction');
    }

    return NextResponse.json(
      {
        transaction: swapJson.swapTransaction,
        message: `SafeSwap X-Ray: Swapping ${solAmt} SOL via Jupiter`,
      },
      { headers: BLINK_HEADERS },
    );
  } catch (error) {
    return NextResponse.json(
      { message: (error as Error).message || 'Swap build failed' },
      { status: 400, headers: BLINK_HEADERS },
    );
  }
}

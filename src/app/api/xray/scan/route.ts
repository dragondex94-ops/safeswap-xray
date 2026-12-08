import { NextRequest, NextResponse } from 'next/server';
import { buildXRayReport, resolveQueryToMint } from '@/lib/coingecko';

export async function GET(req: NextRequest) {
  try {
    const q = req.nextUrl.searchParams.get('q') || 'JUP';
    const mint = await resolveQueryToMint(q);
    const report = await buildXRayReport(mint);
    return NextResponse.json({ ok: true, report });
  } catch (error) {
    return NextResponse.json(
      { ok: false, error: (error as Error).message || 'Failed to scan token' },
      { status: 400 },
    );
  }
}

'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Connection, VersionedTransaction } from '@solana/web3.js';
import type { XRayReport } from '@/lib/coingecko';
import type { PoolTrade } from '@/app/api/xray/trades/route';
import type { WalletHolding } from '@/app/api/xray/wallet/route';

interface TrendingPool {
  address: string;
  symbol: string;
  name: string;
  priceUsd: number;
  liquidityUsd: number;
  change24h: number;
}

interface JupiterQuote {
  outAmount: string;
  priceImpactPct?: string;
  routePlan?: Array<{ swapInfo?: { label?: string } }>;
}

interface WalletScanResult {
  address: string;
  solBalance: number;
  totalTokensUsd: number;
  flaggedCount: number;
  holdings: WalletHolding[];
}

interface SolanaProvider {
  publicKey?: { toString(): string };
  connect: () => Promise<{ publicKey?: { toString(): string } } | boolean | void>;
  disconnect?: () => Promise<void>;
  signAndSendTransaction: (
    tx: VersionedTransaction,
  ) => Promise<{ signature: string }>;
}

const SOL_MINT = 'So11111111111111111111111111111111111111112';
const JUP_HOSTS = ['https://api.jup.ag/swap/v1', 'https://lite-api.jup.ag/swap/v1'];
const DEMO_WALLET = 'vines1vzrYbzLMRdu58ou5XTby4qAqVRLmqo36NKPTg';

function formatUsd(n: number): string {
  if (!n || Number.isNaN(n)) return '$0.00';
  if (n >= 1000) return `$${n.toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
  if (n >= 1) return `$${n.toFixed(2)}`;
  if (n >= 0.001) return `$${n.toFixed(4)}`;
  return `$${n.toFixed(7)}`;
}

function formatCompactUsd(n: number): string {
  if (!n) return '$0';
  if (n >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
  if (n >= 1e6) return `$${(n / 1e6).toFixed(2)}M`;
  if (n >= 1e3) return `$${(n / 1e3).toFixed(1)}K`;
  return `$${n.toFixed(0)}`;
}

function base64ToUint8Array(b64: string): Uint8Array {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

export default function HomePage() {
  const [activeTab, setActiveTab] = useState<'token' | 'wallet'>('token');
  const [query, setQuery] = useState('JUP');
  const [report, setReport] = useState<XRayReport | null>(null);
  const [trades, setTrades] = useState<PoolTrade[]>([]);
  const [trending, setTrending] = useState<TrendingPool[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [walletAddress, setWalletAddress] = useState<string | null>(null);
  const [watchWalletInput, setWatchWalletInput] = useState(DEMO_WALLET);
  const [walletScan, setWalletScan] = useState<WalletScanResult | null>(null);
  const [walletScanning, setWalletScanning] = useState(false);

  const [solBalance, setSolBalance] = useState<number | null>(null);
  const [paySol, setPaySol] = useState<number>(0.05);
  const [quote, setQuote] = useState<JupiterQuote | null>(null);
  const [quoteHost, setQuoteHost] = useState<string>(JUP_HOSTS[0]);
  const [quoteLoading, setQuoteLoading] = useState(false);

  const [riskConfirmed, setRiskConfirmed] = useState(false);
  const [swapLoading, setSwapLoading] = useState(false);
  const [swapMsg, setSwapMsg] = useState<string | null>(null);
  const [txSig, setTxSig] = useState<string | null>(null);
  const [copiedBlink, setCopiedBlink] = useState(false);

  const getProvider = (): SolanaProvider | null => {
    if (typeof window === 'undefined') return null;
    const w = window as unknown as {
      solana?: SolanaProvider;
      solflare?: SolanaProvider;
      phantom?: { solana?: SolanaProvider };
    };
    return w.phantom?.solana || w.solflare || w.solana || null;
  };

  const loadBalance = useCallback(async (addr: string) => {
    try {
      const conn = new Connection('https://api.mainnet-beta.solana.com', 'confirmed');
      const { PublicKey } = await import('@solana/web3.js');
      const lamports = await conn.getBalance(new PublicKey(addr));
      setSolBalance(lamports / 1e9);
    } catch {
      setSolBalance(null);
    }
  }, []);

  const runWalletScan = useCallback(async (addr: string) => {
    setWalletScanning(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/xray/wallet?address=${encodeURIComponent(addr)}`);
      const json = await res.json();
      if (!json.ok) throw new Error(json.error || 'Wallet scan failed');
      setWalletScan({
        address: json.address,
        solBalance: json.solBalance,
        totalTokensUsd: json.totalTokensUsd,
        flaggedCount: json.flaggedCount,
        holdings: json.holdings || [],
      });
    } catch (e) {
      setErrorMsg((e as Error).message);
    } finally {
      setWalletScanning(false);
    }
  }, []);

  const handleWalletToggle = async () => {
    const provider = getProvider();
    if (!provider) {
      setErrorMsg('No browser wallet found вЂ” you can still inspect any wallet in Wallet X-Ray below.');
      setActiveTab('wallet');
      return;
    }
    if (walletAddress) {
      await provider.disconnect?.().catch(() => {});
      setWalletAddress(null);
      setSolBalance(null);
      return;
    }
    try {
      const res = await provider.connect();
      const pk = typeof res === 'object' && res !== null && res.publicKey ? res.publicKey : provider.publicKey; if (!pk) throw new Error('Wallet approved but publicKey was not returned'); const addr = pk.toString();
      setWalletAddress(addr);
      setWatchWalletInput(addr);
      loadBalance(addr);
      runWalletScan(addr);
      setErrorMsg(null);
    } catch (e) {
      setErrorMsg((e as Error).message || 'Wallet connection cancelled');
    }
  };

  const scanToken = useCallback(async (target: string) => {
    setLoading(true);
    setErrorMsg(null);
    setRiskConfirmed(false);
    setSwapMsg(null);
    setTxSig(null);
    setTrades([]);
    try {
      const res = await fetch(`/api/xray/scan?q=${encodeURIComponent(target)}`);
      const json = await res.json();
      if (!json.ok || !json.report) {
        throw new Error(json.error || 'Token scan failed');
      }
      setReport(json.report);
      setActiveTab('token');
      if (json.report.poolAddress) {
        fetch(`/api/xray/trades?pool=${encodeURIComponent(json.report.poolAddress)}`)
          .then((r) => r.json())
          .then((tj) => {
            if (tj.ok && Array.isArray(tj.trades)) setTrades(tj.trades);
          })
          .catch(() => {});
      }
    } catch (e) {
      setErrorMsg((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    scanToken('JUP');
    fetch('/api/xray/trending')
      .then((r) => r.json())
      .then((j) => {
        if (j.ok && Array.isArray(j.items)) setTrending(j.items);
      })
      .catch(() => {});
  }, [scanToken]);

  const fetchQuote = useCallback(async () => {
    if (!report || report.address === SOL_MINT) return;
    setQuoteLoading(true);
    const lamports = Math.round(paySol * 1e9);
    const params = `inputMint=${SOL_MINT}&outputMint=${report.address}&amount=${lamports}&slippageBps=100`;
    for (const host of JUP_HOSTS) {
      try {
        const r = await fetch(`${host}/quote?${params}`);
        if (!r.ok) continue;
        const data = (await r.json()) as JupiterQuote & { error?: string };
        if (data?.outAmount && !data.error) {
          setQuote(data);
          setQuoteHost(host);
          setQuoteLoading(false);
          return;
        }
      } catch {}
    }
    setQuote(null);
    setQuoteLoading(false);
  }, [report, paySol]);

  useEffect(() => {
    fetchQuote();
  }, [fetchQuote]);

  const handleSwap = async () => {
    if (!report) return;
    if (!walletAddress) {
      await handleWalletToggle();
      return;
    }
    const provider = getProvider();
    if (!provider) {
      setErrorMsg('Solana wallet not available');
      return;
    }
    setSwapLoading(true);
    setSwapMsg(null);
    setTxSig(null);
    try {
      const lamports = Math.round(paySol * 1e9);
      const qRes = await fetch(
        `${quoteHost}/quote?inputMint=${SOL_MINT}&outputMint=${report.address}&amount=${lamports}&slippageBps=100`,
      );
      const liveQuote = await qRes.json();
      if (!liveQuote?.outAmount) throw new Error('No Jupiter swap route found');

      const sRes = await fetch(`${quoteHost}/swap`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          quoteResponse: liveQuote,
          userPublicKey: walletAddress,
          wrapAndUnwrapSol: true,
          dynamicComputeUnitLimit: true,
          prioritizationFeeLamports: 'auto',
        }),
      });
      const sJson = await sRes.json();
      if (!sRes.ok || !sJson.swapTransaction) {
        throw new Error(sJson.error || 'Failed to build swap transaction');
      }

      const txBytes = base64ToUint8Array(sJson.swapTransaction);
      const tx = VersionedTransaction.deserialize(txBytes);
      const { signature } = await provider.signAndSendTransaction(tx);
      setTxSig(signature);
      setSwapMsg(`Swap confirmed on Mainnet!`);
      loadBalance(walletAddress);
    } catch (e) {
      setSwapMsg(`Cancelled / Error: ${(e as Error).message}`);
    } finally {
      setSwapLoading(false);
    }
  };

  const downloadXRayCard = () => {
    if (!report) return;
    const canvas = document.createElement('canvas');
    canvas.width = 1200;
    canvas.height = 630;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.fillStyle = '#040c14';
    ctx.fillRect(0, 0, 1200, 630);

    ctx.strokeStyle = 'rgba(20, 184, 166, 0.35)';
    ctx.lineWidth = 3;
    ctx.strokeRect(24, 24, 1152, 582);

    ctx.fillStyle = '#2dd4bf';
    ctx.font = 'bold 24px sans-serif';
    ctx.fillText('SAFESWAP X-RAY  вЂў  POWERED BY COINGECKO', 64, 86);

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 64px sans-serif';
    ctx.fillText(`${report.symbol} (${report.name})`, 64, 175);

    ctx.fillStyle = '#94a3b8';
    ctx.font = '22px monospace';
    ctx.fillText(report.address, 64, 220);

    const badgeCol =
      report.riskLevel === 'HIGH RISK'
        ? '#fb7185'
        : report.riskLevel === 'CAUTION'
          ? '#fbbf24'
          : '#2dd4bf';
    ctx.fillStyle = badgeCol;
    ctx.font = 'bold 84px sans-serif';
    ctx.fillText(`${report.score}/100`, 64, 340);
    ctx.font = 'bold 34px sans-serif';
    ctx.fillText(report.riskLevel, 64, 392);

    ctx.fillStyle = '#cbd5e1';
    ctx.font = '26px sans-serif';
    ctx.fillText(`Liquidity: ${formatCompactUsd(report.liquidityUsd)}  вЂў  Age: ${report.poolAgeLabel}`, 64, 468);
    ctx.fillText(`Mint: ${report.mintAuthority.toUpperCase()}  вЂў  Freeze: ${report.freezeAuthority.toUpperCase()}  вЂў  1H Buys: ${report.buyPressurePct}%`, 64, 515);

    ctx.fillStyle = '#64748b';
    ctx.font = '20px sans-serif';
    ctx.fillText('Scanned on SafeSwap X-Ray (Solana Mainnet + Jupiter V1)', 64, 572);

    const link = document.createElement('a');
    link.download = `safeswap-xray-${report.symbol.toLowerCase()}.png`;
    link.href = canvas.toDataURL('image/png');
    link.click();
  };

  const blinkUrl = useMemo(() => {
    const origin =
      typeof window !== 'undefined'
        ? window.location.origin
        : process.env.NEXT_PUBLIC_APP_URL || 'https://safeswap-xray.vercel.app';
    const target = report?.address || 'JUP';
    return `https://dial.to/?action=solana-action:${origin}/api/actions/${target}`;
  }, [report]);

  const copyBlink = () => {
    navigator.clipboard?.writeText(blinkUrl).catch(() => {});
    setCopiedBlink(true);
    setTimeout(() => setCopiedBlink(false), 1800);
  };

  const sparkPoints = useMemo(() => {
    const pts = report?.sparkline || [1, 1];
    const min = Math.min(...pts);
    const max = Math.max(...pts);
    const span = max - min || 1;
    return pts
      .map((v, i) => {
        const x = (i / Math.max(1, pts.length - 1)) * 400;
        const y = 82 - ((v - min) / span) * 68;
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');
  }, [report]);

  const estimatedOut = useMemo(() => {
    if (!report) return '0';
    if (quote?.outAmount) {
      const val = Number(quote.outAmount) / Math.pow(10, report.decimals);
      return val >= 100 ? val.toFixed(2) : val >= 1 ? val.toFixed(3) : val.toFixed(5);
    }
    return 'вЂ”';
  }, [quote, report]);

  const isHighRisk = report?.riskLevel === 'HIGH RISK';
  const swapLocked = Boolean(isHighRisk && !riskConfirmed);
  const strokeCol =
    report?.riskLevel === 'HIGH RISK'
      ? '#fb7185'
      : report?.riskLevel === 'CAUTION'
        ? '#fbbf24'
        : '#2dd4bf';

  return (
    <div className="relative min-h-screen">
      <div className="fixed inset-0 pointer-events-none overflow-hidden">
        <div className="absolute -top-40 left-1/4 w-[28rem] h-[28rem] rounded-full bg-cyan-500/10 blur-3xl" />
        <div className="absolute bottom-0 right-1/5 w-[26rem] h-[26rem] rounded-full bg-teal-500/10 blur-3xl" />
      </div>

      <div className="relative max-w-6xl mx-auto px-4 sm:px-6 py-5 space-y-5">
        {/* Header */}
        <header className="xray-card rounded-2xl px-4 sm:px-6 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-cyan-400 to-teal-500 flex items-center justify-center shadow-lg shadow-cyan-500/20">
              <svg className="w-5 h-5 text-slate-950" fill="none" stroke="currentColor" strokeWidth="2.5" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-4.35-4.35m1.85-5.15a7 7 0 11-14 0 7 7 0 0114 0z" />
              </svg>
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-extrabold text-lg tracking-tight text-white">SafeSwap X-Ray</span>
                <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-md bg-cyan-400/15 text-cyan-300 border border-cyan-400/30">
                  Consumer App
                </span>
              </div>
              <p className="text-xs text-slate-400">Pre-Swap Token Check &amp; Wallet X-Ray вЂў Powered by CoinGecko</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="bg-slate-950/80 border border-slate-800 rounded-xl p-1 flex text-xs font-bold">
              <button
                type="button"
                onClick={() => setActiveTab('token')}
                className={`px-3 py-1.5 rounded-lg transition ${
                  activeTab === 'token' ? 'bg-cyan-400 text-slate-950' : 'text-slate-400 hover:text-white'
                }`}
              >
                Token X-Ray
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveTab('wallet');
                  if (!walletScan && watchWalletInput) runWalletScan(watchWalletInput);
                }}
                className={`px-3 py-1.5 rounded-lg transition ${
                  activeTab === 'wallet' ? 'bg-cyan-400 text-slate-950' : 'text-slate-400 hover:text-white'
                }`}
              >
                Wallet X-Ray
              </button>
            </div>

            <button
              type="button"
              onClick={handleWalletToggle}
              className={`px-4 py-2 rounded-xl font-bold text-xs sm:text-sm transition border ${
                walletAddress
                  ? 'bg-teal-400/15 text-teal-300 border-teal-400/40'
                  : 'bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-200 border-cyan-400/40'
              }`}
            >
              {walletAddress
                ? `${walletAddress.slice(0, 4)}...${walletAddress.slice(-4)}${
                    solBalance !== null ? ` вЂў ${solBalance.toFixed(3)} SOL` : ''
                  }`
                : 'Connect Wallet'}
            </button>
          </div>
        </header>

        {activeTab === 'token' ? (
          <>
            {/* Search & Trending Strip */}
            <section className="xray-card rounded-2xl p-4 sm:p-5 space-y-3">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  scanToken(query);
                }}
                className="flex flex-col sm:flex-row gap-2.5"
              >
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Paste any Solana token CA or ticker (e.g. JUP, BONK, WIF)..."
                  className="flex-1 bg-slate-950/95 border border-slate-700/80 focus:border-cyan-400 rounded-xl px-4 py-3 text-sm text-white placeholder-slate-500 font-mono outline-none"
                />
                <button
                  type="submit"
                  disabled={loading}
                  className="px-6 py-3 rounded-xl bg-cyan-400 hover:bg-cyan-300 disabled:opacity-60 text-slate-950 font-extrabold text-sm transition shrink-0"
                >
                  {loading ? 'Scanning...' : 'Run X-Ray Scan'}
                </button>
              </form>

              {trending.length > 0 ? (
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="text-slate-400 font-semibold mr-1">Trending Solana Pools:</span>
                  {trending.map((t) => (
                    <button
                      key={t.address}
                      type="button"
                      onClick={() => {
                        setQuery(t.address);
                        scanToken(t.address);
                      }}
                      className="px-2.5 py-1 rounded-lg bg-slate-900/90 hover:bg-cyan-500/20 border border-slate-700/80 text-slate-200 font-bold transition"
                    >
                      {t.symbol}{' '}
                      <span className={t.change24h >= 0 ? 'text-teal-300' : 'text-rose-400'}>
                        {t.change24h >= 0 ? '+' : ''}
                        {t.change24h.toFixed(1)}%
                      </span>
                    </button>
                  ))}
                </div>
              ) : null}

              {errorMsg ? (
                <div className="rounded-xl p-3 bg-rose-500/15 border border-rose-500/40 text-xs font-semibold text-rose-200">
                  {errorMsg}
                </div>
              ) : null}
            </section>

            {/* Main Workspace */}
            {report ? (
              <main className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                {/* Left Report + Trades */}
                <section className="lg:col-span-7 space-y-5">
                  <div className="xray-card rounded-2xl p-5 sm:p-6 space-y-5">
                    <div className="flex flex-wrap items-center justify-between gap-4">
                      <div>
                        <div className="flex items-center gap-2.5">
                          <span className="text-2xl sm:text-3xl font-black text-white">{report.symbol}</span>
                          <span className="text-sm font-semibold text-slate-400">{report.name}</span>
                          <span
                            className={`text-xs font-extrabold px-2.5 py-1 rounded-full border ${
                              report.riskLevel === 'HIGH RISK'
                                ? 'bg-rose-500/20 text-rose-300 border-rose-400/30'
                                : report.riskLevel === 'CAUTION'
                                  ? 'bg-amber-500/20 text-amber-300 border-amber-400/30'
                                  : 'bg-teal-500/20 text-teal-300 border-teal-400/30'
                            }`}
                          >
                            {report.riskLevel}
                          </span>
                        </div>
                        <p className="text-xs text-slate-500 font-mono mt-1 break-all">{report.address}</p>
                      </div>

                      <div className="relative w-20 h-20 flex items-center justify-center shrink-0">
                        <svg className="w-20 h-20 -rotate-90" viewBox="0 0 80 80">
                          <circle cx="40" cy="40" r="32" fill="none" stroke="rgba(148,163,184,0.18)" strokeWidth="7" />
                          <circle
                            cx="40"
                            cy="40"
                            r="32"
                            fill="none"
                            stroke={strokeCol}
                            strokeWidth="7"
                            strokeLinecap="round"
                            strokeDasharray="201"
                            strokeDashoffset={Math.round(201 * (1 - report.score / 100))}
                          />
                        </svg>
                        <div className="absolute inset-0 flex flex-col items-center justify-center">
                          <span className="text-xl font-black leading-none" style={{ color: strokeCol }}>
                            {report.score}
                          </span>
                          <span className="text-[10px] font-bold text-slate-500">/100</span>
                        </div>
                      </div>
                    </div>

                    <div
                      className={`rounded-xl p-4 border text-sm leading-relaxed ${
                        report.riskLevel === 'HIGH RISK'
                          ? 'bg-rose-500/15 border-rose-500/40 text-rose-100'
                          : report.riskLevel === 'CAUTION'
                            ? 'bg-amber-500/10 border-amber-500/30 text-amber-100'
                            : 'bg-teal-500/10 border-teal-500/30 text-teal-100'
                      }`}
                    >
                      {report.verdict}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="rounded-xl bg-slate-950/80 border border-slate-800 p-3.5">
                        <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Liquidity &amp; Pool Age</div>
                        <div className="text-lg font-extrabold text-white mt-1">
                          {formatCompactUsd(report.liquidityUsd)} вЂў {report.poolAgeLabel}
                        </div>
                        <div className="text-xs text-slate-400 mt-0.5">Top Pool: {report.poolDex}</div>
                      </div>

                      <div className="rounded-xl bg-slate-950/80 border border-slate-800 p-3.5">
                        <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Mint &amp; Freeze Authority</div>
                        <div
                          className={`text-lg font-extrabold mt-1 ${
                            report.mintAuthority === 'yes' || report.freezeAuthority === 'yes'
                              ? 'text-rose-400'
                              : 'text-teal-300'
                          }`}
                        >
                          Mint: {report.mintAuthority.toUpperCase()} вЂў Freeze: {report.freezeAuthority.toUpperCase()}
                        </div>
                        <div className="text-xs text-slate-400 mt-0.5">CoinGecko Token Security Info</div>
                      </div>

                      <div className="rounded-xl bg-slate-950/80 border border-slate-800 p-3.5">
                        <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Top-10 Holders</div>
                        <div className="text-lg font-extrabold text-white mt-1">
                          {report.top10Pct !== null ? `${report.top10Pct.toFixed(1)}% Supply` : 'N/A'}
                        </div>
                        <div className="text-xs text-slate-400 mt-0.5">
                          {report.holdersCount !== null
                            ? `${report.holdersCount.toLocaleString('en-US')} total holders`
                            : 'Onchain holder metrics'}
                        </div>
                      </div>

                      <div className="rounded-xl bg-slate-950/80 border border-slate-800 p-3.5">
                        <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">1H Buy vs Sell Pressure</div>
                        <div className="text-lg font-extrabold text-cyan-300 mt-1">
                          {report.buyPressurePct}% Buys ({report.buys1h} / {report.sells1h})
                        </div>
                        <div className="w-full h-2 rounded-full bg-rose-500/40 overflow-hidden mt-2">
                          <div className="h-full bg-cyan-400 transition-all duration-300" style={{ width: `${report.buyPressurePct}%` }} />
                        </div>
                      </div>
                    </div>

                    <div className="rounded-xl bg-slate-950/80 border border-slate-800 p-4">
                      <div className="flex items-center justify-between mb-2">
                        <div>
                          <span className="text-xs font-bold uppercase tracking-wider text-slate-400">24H Pool OHLCV</span>
                          <div className="text-xl font-black text-white">
                            {formatUsd(report.priceUsd)}{' '}
                            <span className={`text-xs font-bold ${report.change24h >= 0 ? 'text-teal-300' : 'text-rose-400'}`}>
                              {report.change24h >= 0 ? '+' : ''}
                              {report.change24h.toFixed(2)}%
                            </span>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={downloadXRayCard}
                          className="px-3 py-1.5 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-400/40 text-xs font-bold text-cyan-200 transition"
                        >
                          Download X-Ray Card PNG
                        </button>
                      </div>
                      <svg className="w-full h-24" viewBox="0 0 400 90" preserveAspectRatio="none">
                        <polyline
                          fill="none"
                          stroke={strokeCol}
                          strokeWidth="3"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          points={sparkPoints}
                        />
                      </svg>
                    </div>
                  </div>

                  {/* Live Pool Trades & Whale Feed */}
                  <div className="xray-card rounded-2xl p-5 space-y-3">
                    <div className="flex items-center justify-between">
                      <h3 className="text-sm font-extrabold text-white">Live Pool Trades &amp; Whale Flow</h3>
                      <span className="text-[11px] font-semibold text-slate-400">CoinGecko Onchain Trades</span>
                    </div>
                    {trades.length === 0 ? (
                      <p className="text-xs text-slate-500">Loading recent DEX trades...</p>
                    ) : (
                      <div className="divide-y divide-slate-800/80">
                        {trades.slice(0, 6).map((tr, idx) => (
                          <div key={`${tr.txHash}-${idx}`} className="py-2 flex items-center justify-between text-xs">
                            <div className="flex items-center gap-2">
                              <span
                                className={`px-2 py-0.5 rounded font-extrabold uppercase text-[10px] ${
                                  tr.kind === 'buy'
                                    ? 'bg-teal-500/20 text-teal-300'
                                    : 'bg-rose-500/20 text-rose-300'
                                }`}
                              >
                                {tr.kind}
                              </span>
                              <span className="font-bold text-white">{formatUsd(tr.volumeUsd)}</span>
                              {tr.isWhale ? (
                                <span className="px-1.5 py-0.5 rounded bg-amber-400/20 text-amber-300 text-[10px] font-extrabold">
                                  WHALE
                                </span>
                              ) : null}
                            </div>
                            <div className="flex items-center gap-3 text-slate-400 font-mono">
                              <span>@ {formatUsd(tr.priceUsd)}</span>
                              {tr.txHash ? (
                                <a
                                  href={`https://solscan.io/tx/${tr.txHash}`}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="text-cyan-300 hover:underline"
                                >
                                  TX в†’
                                </a>
                              ) : null}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </section>

                {/* Right Swap + Blink */}
                <aside className="lg:col-span-5 space-y-5">
                  <div className="xray-card rounded-2xl p-5 space-y-4">
                    <div className="flex items-center justify-between">
                      <div>
                        <h2 className="text-base font-extrabold text-white">Protected Quick Swap</h2>
                        <p className="text-xs text-slate-400">Jupiter V1 Route вЂў Verified Before Signing</p>
                      </div>
                      <span className="text-[10px] font-extrabold px-2.5 py-1 rounded-lg bg-teal-400/15 text-teal-300">MAINNET</span>
                    </div>

                    <div className="rounded-xl bg-slate-950/85 border border-slate-800 p-3.5 space-y-2.5">
                      <div className="flex justify-between text-xs text-slate-400 font-bold">
                        <span>YOU PAY (SOL)</span>
                        <span>{solBalance !== null ? `Bal: ${solBalance.toFixed(4)} SOL` : ''}</span>
                      </div>
                      <div className="text-2xl font-black text-white">{paySol} SOL</div>
                      <div className="grid grid-cols-4 gap-2">
                        {[0.05, 0.1, 0.25, 0.5].map((amt) => (
                          <button
                            key={amt}
                            type="button"
                            onClick={() => setPaySol(amt)}
                            className={`py-1.5 rounded-lg text-xs font-extrabold border ${
                              paySol === amt
                                ? 'bg-cyan-500 border-cyan-300 text-slate-950'
                                : 'bg-slate-900 border-slate-700 text-slate-300'
                            }`}
                          >
                            {amt}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="rounded-xl bg-slate-950/85 border border-slate-800 p-3.5">
                      <div className="text-xs text-slate-400 font-bold">ESTIMATED RECEIVE</div>
                      <div className="text-xl font-black text-cyan-300 mt-1">
                        {quoteLoading ? 'Quoting...' : `в‰€ ${estimatedOut} ${report.symbol}`}
                      </div>
                      <div className="text-xs text-slate-500 mt-0.5">
                        Route: Jupiter {quote?.routePlan?.[0]?.swapInfo?.label ? `вЂў ${quote.routePlan[0].swapInfo.label}` : 'Aggregator'}
                      </div>
                    </div>

                    {isHighRisk ? (
                      <div className="rounded-xl p-3 bg-rose-500/15 border border-rose-500/40 space-y-2">
                        <p className="text-xs font-bold text-rose-200">
                          Warning: High risk score ({report.score}/100). Review the flags on the left before swapping.
                        </p>
                        <label className="flex items-center gap-2 text-xs text-rose-100 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={riskConfirmed}
                            onChange={(e) => setRiskConfirmed(e.target.checked)}
                            className="rounded accent-rose-500"
                          />
                          <span>I understand the risk and want to unlock swap</span>
                        </label>
                      </div>
                    ) : null}

                    <button
                      type="button"
                      disabled={swapLocked || swapLoading}
                      onClick={handleSwap}
                      className={`w-full py-3.5 rounded-xl font-extrabold text-sm transition ${
                        swapLocked
                          ? 'bg-slate-800 text-slate-500 cursor-not-allowed'
                          : isHighRisk
                            ? 'bg-rose-500 hover:bg-rose-400 text-white'
                            : 'bg-teal-400 hover:bg-teal-300 text-slate-950'
                      }`}
                    >
                      {swapLoading
                        ? 'Waiting for Wallet...'
                        : swapLocked
                          ? 'Swap Locked (High Risk Token)'
                          : walletAddress
                            ? `Swap ${paySol} SOL в†’ ${report.symbol}`
                            : 'Connect Wallet to Swap'}
                    </button>

                    {swapMsg ? (
                      <div className="rounded-xl p-3 text-xs font-bold text-center bg-teal-500/15 border border-teal-400/40 text-teal-200">
                        {swapMsg}
                      </div>
                    ) : null}

                    {txSig ? (
                      <a
                        href={`https://solscan.io/tx/${txSig}`}
                        target="_blank"
                        rel="noreferrer"
                        className="block w-full text-center py-2.5 rounded-xl bg-cyan-500/15 border border-cyan-400/40 text-xs font-extrabold text-cyan-200"
                      >
                        View on Solscan ({txSig.slice(0, 8)}...) в†’
                      </a>
                    ) : null}
                  </div>

                  {/* Blink Card */}
                  <div className="xray-card rounded-2xl p-5 space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-extrabold uppercase tracking-wider text-cyan-300">Shareable Solana Blink</span>
                      <span className="text-[11px] text-slate-400">Actions API v2</span>
                    </div>
                    <p className="text-xs text-slate-400">
                      Share this live X-Ray security card + 1-tap Jupiter swap anywhere on X:
                    </p>
                    <div className="rounded-xl bg-slate-950/90 border border-slate-800 px-3 py-2.5 text-[11px] font-mono text-cyan-300 truncate">
                      {blinkUrl}
                    </div>
                    <button
                      type="button"
                      onClick={copyBlink}
                      className="w-full py-2.5 rounded-xl bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-400/40 text-xs font-extrabold text-cyan-200 transition"
                    >
                      {copiedBlink ? 'Copied Blink URL!' : 'Copy Blink URL'}
                    </button>
                  </div>
                </aside>
              </main>
            ) : null}
          </>
        ) : (
          /* Wallet X-Ray Tab */
          <section className="xray-card rounded-2xl p-5 sm:p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-xl font-black text-white">Wallet Portfolio X-Ray</h2>
                <p className="text-xs text-slate-400">
                  Batch-scans all SPL tokens in any Solana wallet via CoinGecko Onchain Multi-Token API
                </p>
              </div>
              {walletScan ? (
                <div className="flex items-center gap-4 text-right">
                  <div>
                    <div className="text-[10px] font-bold uppercase text-slate-400">SOL + Token Value</div>
                    <div className="text-lg font-black text-teal-300">
                      {walletScan.solBalance.toFixed(3)} SOL вЂў {formatUsd(walletScan.totalTokensUsd)}
                    </div>
                  </div>
                  <div className="px-3 py-1.5 rounded-xl bg-slate-950 border border-slate-800 text-xs font-bold text-amber-300">
                    {walletScan.flaggedCount} Flagged
                  </div>
                </div>
              ) : null}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                runWalletScan(watchWalletInput);
              }}
              className="flex flex-col sm:flex-row gap-2.5"
            >
              <input
                value={watchWalletInput}
                onChange={(e) => setWatchWalletInput(e.target.value)}
                placeholder="Paste any Solana wallet address..."
                className="flex-1 bg-slate-950/95 border border-slate-700/80 focus:border-cyan-400 rounded-xl px-4 py-3 text-sm text-white font-mono outline-none"
              />
              <button
                type="submit"
                disabled={walletScanning}
                className="px-6 py-3 rounded-xl bg-cyan-400 hover:bg-cyan-300 text-slate-950 font-extrabold text-sm shrink-0"
              >
                {walletScanning ? 'Scanning Wallet...' : 'Scan Wallet'}
              </button>
            </form>

            {walletScan ? (
              walletScan.holdings.length === 0 ? (
                <p className="text-sm text-slate-400">No non-zero SPL token balances found in this wallet.</p>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {walletScan.holdings.map((h) => (
                    <div
                      key={h.mint}
                      className="rounded-xl bg-slate-950/80 border border-slate-800 p-4 flex items-center justify-between gap-3"
                    >
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-extrabold text-white">{h.symbol}</span>
                          <span
                            className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full ${
                              h.status === 'SAFE'
                                ? 'bg-teal-500/20 text-teal-300'
                                : h.status === 'LOW LIQ'
                                  ? 'bg-amber-500/20 text-amber-300'
                                  : 'bg-rose-500/20 text-rose-300'
                            }`}
                          >
                            {h.status}
                          </span>
                        </div>
                        <div className="text-xs text-slate-400 mt-1">
                          Bal: {h.amount.toLocaleString('en-US', { maximumFractionDigits: 4 })} вЂў{' '}
                          {formatUsd(h.valueUsd)}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setQuery(h.mint);
                          scanToken(h.mint);
                        }}
                        className="px-3 py-1.5 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-400/40 text-xs font-bold text-cyan-200 shrink-0"
                      >
                        X-Ray в†’
                      </button>
                    </div>
                  ))}
                </div>
              )
            ) : null}
          </section>
        )}

        <footer className="text-center text-xs text-slate-500 pt-2">
          SafeSwap X-Ray вЂў Market, Pool, Trade &amp; Security Data Powered by CoinGecko
        </footer>
      </div>
    </div>
  );
}

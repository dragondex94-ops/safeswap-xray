import type { Metadata } from 'next';
import { Inter, JetBrains_Mono } from 'next/font/google';
import './globals.css';

const inter = Inter({ subsets: ['latin'], variable: '--font-inter' });
const mono = JetBrains_Mono({ subsets: ['latin'], variable: '--font-mono' });

export const metadata: Metadata = {
  title: 'SafeSwap X-Ray — Pre-Swap Solana Token Security & Liquidity Scanner',
  description:
    'Scan any Solana token before you swap: liquidity, pool age, mint/freeze authority, holder concentration, and 1h buy/sell pressure powered by CoinGecko.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${inter.variable} ${mono.variable}`}>
      <body className="min-h-screen antialiased xray-grid font-sans selection:bg-cyan-400 selection:text-slate-950">
        {children}
      </body>
    </html>
  );
}

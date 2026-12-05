import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { Navbar } from '../components/Navbar';
import './globals.css';

export const metadata: Metadata = {
  title: 'Veyrith — Universal Onchain Reputation Passport',
  description: 'Your work speaks. Your reputation proves it.',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-slate-950 text-slate-100 antialiased">
        <Navbar />
        {children}
      </body>
    </html>
  );
}

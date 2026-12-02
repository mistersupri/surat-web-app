import type { Metadata, Viewport } from 'next';
import { headers } from 'next/headers';
import { jakarta } from './fonts';
import { Providers } from './providers';
import { themeBootScript } from '@/components/app/theme';
import { getBranding } from '@/server/branding';
import './globals.css';

/** Judul tab, deskripsi, dan ikon diambil dari Pengaturan > Tampilan sehingga admin dapat mengubahnya. */
export async function generateMetadata(): Promise<Metadata> {
  const b = await getBranding();
  return {
    title: { default: b.judul_tab, template: `%s | ${b.judul_tab}` },
    description: b.deskripsi,
    applicationName: b.nama,
    ...(b.ikonUrl ? { icons: { icon: [{ url: `${b.ikonUrl}&s=32`, sizes: '32x32', type: 'image/png' }, { url: `${b.ikonUrl}&s=64`, sizes: '64x64', type: 'image/png' }], apple: [{ url: `${b.ikonUrl}&s=180`, sizes: '180x180', type: 'image/png' }] } } : {}),
  };
}

// Dirender per permintaan: CSP bernonce (src/proxy.ts) tidak dapat dipakai pada halaman yang dibuat saat build.
export const dynamic = 'force-dynamic';

export const viewport: Viewport = { width: 'device-width', initialScale: 1, viewportFit: 'cover', themeColor: '#ffffff' };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const branding = await getBranding();
  const nonce = (await headers()).get('x-nonce') ?? undefined;
  return (
    <html lang="id" className={jakarta.variable} data-theme="light" suppressHydrationWarning>
      <head>
        {/* Tema dipasang sebelum halaman tampil, agar tidak berkedip. */}
        <script nonce={nonce} dangerouslySetInnerHTML={{ __html: themeBootScript }} />
      </head>
      <body className="min-h-dvh antialiased">
        <a href="#isi" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[100] focus:rounded-md focus:bg-primary focus:px-4 focus:py-2 focus:text-primary-foreground">Lewati ke isi halaman</a>
        <Providers branding={branding}>{children}</Providers>
      </body>
    </html>
  );
}

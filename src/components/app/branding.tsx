'use client';
import { createContext, useContext } from 'react';
import { DEFAULT_BRANDING, toPublicBranding, type PublicBranding } from '@/domain/branding';

const Ctx = createContext<PublicBranding>(toPublicBranding(DEFAULT_BRANDING));
export const BrandingProvider = Ctx.Provider;
export const useBranding = () => useContext(Ctx);

/**
 * Nama aplikasi di menu samping, kepala halaman ponsel, dan halaman masuk. Ikon hanya tampil bila admin sudah
 * mengunggahnya (tanpa itu, nama ditulis sebagai teks; tidak ada logo rekaan). Logo dipasang utuh (object-contain,
 * tanpa dipotong sudutnya) dan setinggi dua baris teks di sampingnya agar seimbang.
 * size "sm": kepala halaman ponsel, cukup nama tanpa keterangan agar tidak terpotong.
 */
export function BrandMark({ size = 'md', compact }: { size?: 'sm' | 'md' | 'lg'; compact?: boolean }) {
  const b = useBranding();
  const icon = { sm: 'size-8', md: 'size-10', lg: 'size-12' }[size];
  const name = { sm: 'text-base', md: 'text-[17px]', lg: 'text-2xl' }[size];
  // Menu samping terlipat: hanya ikon, atau huruf pertama nama bila belum ada ikon.
  if (compact) {
    return b.ikonUrl
      ? <img src={b.ikonUrl} alt={b.nama} className="size-9 shrink-0 object-contain" />
      : <span aria-label={b.nama} className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary text-base font-bold text-primary-foreground">{b.nama.charAt(0).toUpperCase()}</span>;
  }
  return (
    <span className="flex min-w-0 items-center gap-3">
      {b.ikonUrl && <img src={b.ikonUrl} alt="" className={`${icon} shrink-0 object-contain`} />}
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className={`truncate font-bold leading-tight tracking-tight text-foreground ${name}`}>{b.nama}</span>
        {b.tagline && size !== 'sm' && <span className="truncate text-xs leading-snug text-muted-foreground">{b.tagline}</span>}
      </span>
    </span>
  );
}

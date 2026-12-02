'use client';
import * as React from 'react';
import { Popover as P } from 'radix-ui';
import { CheckIcon, ChevronDownIcon, PlusIcon, SearchIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { fieldBase } from './input';

export interface ComboOption { value: string; label?: string; description?: string }

const MAX_SHOWN = 100;
const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

/**
 * Pilihan dengan kotak cari (select yang dapat dicari). Tombol menampilkan pilihan sekarang; ketuk untuk membuka daftar,
 * ketik untuk menyaring kode, nama, atau keterangan. Panah atas/bawah, Enter, dan Escape bekerja dari kotak cari.
 * `allowCustom`: teks yang diketik boleh dipakai walau tidak ada di daftar. `emptyLabel`: baris pertama untuk mengosongkan pilihan.
 * Daftar yang sangat panjang hanya menampilkan 100 baris pertama hasil saringan.
 */
export function Combobox({ id, value, onChange, options, placeholder = 'Pilih…', searchPlaceholder = 'Cari…', emptyLabel, allowCustom, normalizeCustom, mono, disabled, className, noResults = 'Tidak ada yang cocok.', ...aria }: {
  id?: string; value: string; onChange: (value: string) => void; options: ComboOption[]; placeholder?: string; searchPlaceholder?: string;
  emptyLabel?: string; allowCustom?: boolean; normalizeCustom?: (v: string) => string; mono?: boolean; disabled?: boolean; className?: string; noResults?: string;
  'aria-invalid'?: boolean | 'true' | 'false'; 'aria-describedby'?: string; 'aria-label'?: string; required?: boolean;
}) {
  const uid = React.useId();
  const [open, setOpen] = React.useState(false);
  const [q, setQ] = React.useState('');
  const [active, setActive] = React.useState(0);
  const listRef = React.useRef<HTMLDivElement>(null);

  const current = options.find((o) => o.value === value);
  const query = norm(q.trim());
  const filtered = React.useMemo(() => {
    if (!query) return options;
    const hits = options.filter((o) => norm(`${o.value} ${o.label ?? ''} ${o.description ?? ''}`).includes(query));
    // Kecocokan di awal kode atau nama diutamakan.
    const rank = (o: ComboOption) => (norm(o.value).startsWith(query) ? 0 : norm(o.label ?? '').startsWith(query) ? 1 : 2);
    return hits.map((o, i) => [o, i] as const).sort((a, b) => rank(a[0]) - rank(b[0]) || a[1] - b[1]).map(([o]) => o);
  }, [options, query]);
  const shown = filtered.slice(0, MAX_SHOWN);
  const customValue = normalizeCustom ? normalizeCustom(q.trim()) : q.trim();
  const showCustom = !!allowCustom && !!q.trim() && !options.some((o) => norm(o.value) === norm(customValue) || norm(o.label ?? '') === norm(customValue));

  type Row = { key: string; value: string; label: string; description?: string; kind: 'empty' | 'option' | 'custom' };
  const rows: Row[] = [
    ...(emptyLabel && !query ? [{ key: 'kosong', value: '', label: emptyLabel, kind: 'empty' as const }] : []),
    ...shown.map((o) => ({ key: `o:${o.value}`, value: o.value, label: o.label ?? o.value, description: o.description, kind: 'option' as const })),
    ...(showCustom ? [{ key: 'baru', value: customValue, label: customValue, kind: 'custom' as const }] : []),
  ];

  React.useEffect(() => {
    if (!open) return;
    listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [active, open]);

  const pick = (r: Row) => { onChange(r.value); setOpen(false); setQ(''); };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive((i) => Math.min(rows.length - 1, i + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((i) => Math.max(0, i - 1)); }
    else if (e.key === 'Home') { e.preventDefault(); setActive(0); }
    else if (e.key === 'End') { e.preventDefault(); setActive(Math.max(0, rows.length - 1)); }
    else if (e.key === 'Enter') { e.preventDefault(); if (rows[active]) pick(rows[active]); }
  };

  const shownLabel = current ? (current.label ?? current.value) : value;
  return (
    <P.Root open={open} onOpenChange={(o) => { setOpen(o); setActive(0); if (!o) setQ(''); }}>
      <P.Trigger asChild disabled={disabled}>
        <button type="button" id={id} role="combobox" aria-expanded={open} aria-haspopup="listbox" aria-controls={`${uid}-daftar`} disabled={disabled} {...aria}
          className={cn(fieldBase, 'flex h-11 items-center justify-between gap-2 py-2 text-left sm:h-10', mono && 'font-mono', className)}>
          <span className={cn('min-w-0 truncate', !shownLabel && 'text-muted-foreground')}>{shownLabel || placeholder}</span>
          <ChevronDownIcon aria-hidden className={cn('size-4 shrink-0 text-muted-foreground transition-transform duration-150', open && 'rotate-180')} />
        </button>
      </P.Trigger>
      <P.Portal>
        <P.Content align="start" sideOffset={6} collisionPadding={12}
          onOpenAutoFocus={(e) => { e.preventDefault(); (e.currentTarget as HTMLElement).querySelector<HTMLInputElement>('input')?.focus(); }}
          className={cn(
            'z-[60] w-(--radix-popover-trigger-width) min-w-[16rem] origin-(--radix-popover-content-transform-origin) overflow-hidden rounded-2xl border border-border bg-card text-card-foreground shadow-lg',
            'data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-[0.97] data-[state=open]:duration-150',
            'data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-[0.97] data-[state=closed]:duration-100',
          )}>
          <div className="relative border-b border-border p-2">
            <SearchIcon aria-hidden className="pointer-events-none absolute left-5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <input value={q} onChange={(e) => { setQ(e.target.value); setActive(0); }} onKeyDown={onKey} placeholder={searchPlaceholder} aria-label={searchPlaceholder}
              role="searchbox" aria-controls={`${uid}-daftar`} aria-activedescendant={rows[active] ? `${uid}-${active}` : undefined}
              autoComplete="off" spellCheck={false}
              className="h-10 w-full rounded-xl border border-input/60 bg-background pl-9 pr-3 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/15 sm:h-9 sm:text-sm" />
          </div>
          <div ref={listRef} id={`${uid}-daftar`} role="listbox" className="max-h-72 overflow-y-auto overscroll-contain p-1.5">
            {rows.length === 0 && <p className="px-3 py-6 text-center text-sm text-muted-foreground">{noResults}</p>}
            {rows.map((r, i) => {
              const selected = r.kind !== 'custom' && r.value === value;
              return (
                <div key={r.key} id={`${uid}-${i}`} data-index={i} role="option" aria-selected={selected}
                  onMouseMove={() => setActive(i)} onMouseDown={(e) => e.preventDefault()} onClick={() => pick(r)}
                  className={cn('flex min-h-11 cursor-pointer items-start gap-2 rounded-xl px-3 py-2 text-base sm:min-h-9 sm:text-sm', i === active && 'bg-muted', r.kind === 'empty' && 'text-muted-foreground')}>
                  {r.kind === 'custom' ? <PlusIcon aria-hidden className="mt-0.5 size-4 shrink-0 text-primary" /> : <CheckIcon aria-hidden className={cn('mt-0.5 size-4 shrink-0 text-primary', !selected && 'invisible')} />}
                  <span className="min-w-0 flex-1">
                    {r.kind === 'custom'
                      ? <span>Pakai <span className="font-semibold">“{r.label}”</span></span>
                      : <span className={cn('block', mono && r.description && 'font-mono font-semibold', selected && 'font-semibold')}>{r.label}</span>}
                    {r.description && <span className="block text-sm leading-snug text-muted-foreground sm:text-[13px]">{r.description}</span>}
                  </span>
                </div>
              );
            })}
            {filtered.length > MAX_SHOWN && <p className="px-3 py-2 text-center text-xs text-muted-foreground">Menampilkan {MAX_SHOWN} dari {filtered.length}. Ketik lebih banyak untuk mempersempit.</p>}
          </div>
        </P.Content>
      </P.Portal>
    </P.Root>
  );
}

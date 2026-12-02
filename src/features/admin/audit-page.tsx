'use client';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { Combobox } from '@/components/ui/combobox';
import { Input, NativeSelect } from '@/components/ui/input';
import { Field } from '@/components/app/form-field';
import { ExportMenu } from '@/components/app/data-table';
import { Pager, SearchForm } from '@/components/app/list-controls';
import { Page, PageHeader } from '@/components/app/page';
import { Async, Empty } from '@/components/app/states';
import { Stamp } from '@/components/app/status';
import { useListState } from '@/components/app/use-list-state';
import { AUDIT_GROUPS, auditEntitas, auditGroupOf, auditLabel, auditLink } from '@/domain/audit';
import { useUserOptions } from '@/features/letters-in/api';
import { api, qs } from '@/lib/api-client';
import { fmtDateTime } from '@/lib/format';
import { Button } from '@/components/ui/button';

interface Entry { id: number; aksi: string; entitas: string | null; entitas_id: string | null; detail: Record<string, unknown> | null; ip: string | null; created_at: string; user_nama: string | null }

const SIZE = 30;

/** Rincian satu catatan: nama isian dan nilainya, tanpa tanda kurung kurawal. */
const labelKey = (k: string) => k.charAt(0).toUpperCase() + k.slice(1).replace(/_/g, ' ');
function valueText(v: unknown): string {
  if (v == null || v === '') return '-';
  if (Array.isArray(v)) return v.length ? v.map(valueText).join(', ') : '-';
  if (typeof v === 'object') return JSON.stringify(v);
  if (typeof v === 'boolean') return v ? 'Ya' : 'Tidak';
  return String(v);
}

/**
 * Catatan kegiatan (audit): jejak tidak dapat diubah dari setiap perubahan penting: siapa, apa, pada data mana, kapan, dari alamat mana,
 * lengkap dengan rinciannya. Dapat disaring menurut pelaku, kelompok kegiatan, dan tanggal, lalu diekspor.
 */
export function AuditPage() {
  const ls = useListState('semua');
  const { q, page, set, filters } = ls;
  const users = useUserOptions();
  const params = { q, user: filters.pengguna, kelompok: filters.kelompok, dari: filters.dari, sampai: filters.sampai };
  const query = useQuery({
    queryKey: ['audit', params, page],
    queryFn: () => api.get<{ items: Entry[]; total: number }>(`/audit${qs({ ...params, limit: SIZE, offset: (page - 1) * SIZE })}`),
    placeholderData: (p) => p,
  });
  const filtered = Boolean(q || filters.pengguna || filters.kelompok || filters.dari || filters.sampai);
  return (
    <Page>
      <PageHeader title="Catatan Kegiatan" intro="Jejak audit: setiap tindakan penting (masuk, mencatat dan memproses surat, mengubah data, mengatur pengguna dan peran, cadangan) dicatat otomatis beserta pelaku, waktu, dan rinciannya. Catatan tidak dapat diubah atau dihapus.">
        <ExportMenu path="/audit" params={params} />
      </PageHeader>
      <Card><CardContent className="flex flex-col gap-4">
        <SearchForm value={q} onSearch={(v) => set({ q: v })} label="Cari catatan" placeholder="Nomor data, kegiatan, alamat IP, atau isi rincian" />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Pelaku">
            {(p) => <Combobox {...p} value={filters.pengguna || ''} onChange={(v) => set({ pengguna: v })} emptyLabel="Semua pelaku" placeholder="Semua pelaku" searchPlaceholder="Cari nama…"
              options={(users.data || []).map((u) => ({ value: String(u.id), label: u.nama, description: u.username }))} />}
          </Field>
          <Field label="Kelompok kegiatan">
            {(p) => <NativeSelect {...p} value={filters.kelompok || ''} onChange={(e) => set({ kelompok: e.target.value })}><option value="">Semua kegiatan</option>{AUDIT_GROUPS.map((g) => <option key={g.kode} value={g.kode}>{g.label}</option>)}</NativeSelect>}
          </Field>
          <Field label="Dari tanggal">{(p) => <Input {...p} type="date" value={filters.dari || ''} max={filters.sampai || undefined} onChange={(e) => set({ dari: e.target.value })} />}</Field>
          <Field label="Sampai tanggal">{(p) => <Input {...p} type="date" value={filters.sampai || ''} min={filters.dari || undefined} onChange={(e) => set({ sampai: e.target.value })} />}</Field>
        </div>
        {filtered && <div><Button variant="outline" size="sm" onClick={() => set({ q: '', pengguna: '', kelompok: '', dari: '', sampai: '' })}>Hapus saringan</Button></div>}
      </CardContent></Card>
      <Async q={query} isEmpty={(d) => d.items.length === 0} empty={<Empty title="Tidak ada catatan yang cocok" text={filtered ? 'Longgarkan saringan di atas.' : undefined} />}>
        {(d) => (
          <div className="flex flex-col gap-5">
            <p className="text-sm text-muted-foreground">{d.total.toLocaleString('id-ID')} catatan{filtered ? ' sesuai saringan' : ''}. Yang terbaru di atas.</p>
            <ol className="flex flex-col gap-3">
              {d.items.map((e) => {
                const grup = auditGroupOf(e.aksi);
                const link = auditLink(e.entitas, e.entitas_id);
                const rinci = Object.entries(e.detail || {}).filter(([, v]) => v !== undefined);
                return (
                  <li key={e.id}><Card><CardContent className="flex flex-col gap-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-sm text-muted-foreground">{fmtDateTime(e.created_at)}</p>
                      {grup && <Badge tone="neutral">{grup.label}</Badge>}
                    </div>
                    <p className="text-lg"><strong>{e.user_nama || 'Sistem'}</strong>: {auditLabel(e.aksi)}</p>
                    <p className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                      {auditEntitas(e.entitas)}{e.entitas_id && (link ? <Link href={link} className="no-underline"><Stamp>{e.entitas_id}</Stamp></Link> : <Stamp>{e.entitas_id}</Stamp>)}
                      {e.ip && <span>dari alamat {e.ip}</span>}
                      <span className="font-mono text-xs">{e.aksi}</span>
                    </p>
                    {rinci.length > 0 && (
                      <details className="group rounded-xl bg-muted/60 px-3 py-2 text-sm">
                        <summary className="cursor-pointer font-semibold marker:text-muted-foreground">Rincian ({rinci.length})</summary>
                        <dl className="mt-2 grid gap-x-4 gap-y-1 sm:grid-cols-[max-content_1fr]">
                          {rinci.map(([k, v]) => <div key={k} className="contents"><dt className="text-muted-foreground">{labelKey(k)}</dt><dd className="min-w-0 [overflow-wrap:anywhere]">{valueText(v)}</dd></div>)}
                        </dl>
                      </details>
                    )}
                  </CardContent></Card></li>
                );
              })}
            </ol>
            <Pager page={page} pageSize={SIZE} total={d.total} onPage={(p) => set({ halaman: p })} />
          </div>
        )}
      </Async>
    </Page>
  );
}

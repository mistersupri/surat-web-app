'use client';
import { useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { ChevronDownIcon, ChevronRightIcon, XIcon } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input, NativeSelect } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { FilterPanel, PagerFull, SortHead } from '@/components/app/data-table';
import { Field } from '@/components/app/form-field';
import { FilterButtons, SearchForm } from '@/components/app/list-controls';
import { Page, PageHeader, Panel, Section } from '@/components/app/page';
import { Async, Empty, Loading } from '@/components/app/states';
import { Stamp } from '@/components/app/status';
import { useListState } from '@/components/app/use-list-state';
import { BULAN } from '@/domain/calendar';
import { SIFAT } from '@/domain/letter-in';
import { REF_KATEGORI } from '@/domain/reference';
import { useRefValues } from '@/features/reference/api';
import { KlasifikasiField } from '@/features/reference/pickers';
import { api, qs } from '@/lib/api-client';
import { fmtDate } from '@/lib/format';

interface Year { tahun: number; masuk: { bulan: number; nama: string; jumlah: number }[]; keluar: { bulan: number; nama: string; jumlah: number }[] }
interface Item { id: number; no_agenda: string; nomor: string | null; perihal: string; pihak: string; tanggal: string; dokumen: number }
interface Hit extends Item { arah: 'masuk' | 'keluar'; jenis: string; kode_klasifikasi: string | null; sifat: string; status: string }
type Arah = 'semua' | 'masuk' | 'keluar';

const EMPTY_F = { tahun: '', bulan: '', dari: '', sampai: '', jenis: '', klasifikasi: '', sifat: '', instansi: '' };
const FILTER_LABEL: Record<keyof typeof EMPTY_F, string> = { tahun: 'Tahun', bulan: 'Bulan', dari: 'Dari', sampai: 'Sampai', jenis: 'Jenis', klasifikasi: 'Klasifikasi', sifat: 'Sifat', instansi: 'Instansi' };
const hrefOf = (arah: 'masuk' | 'keluar', id: number) => (arah === 'masuk' ? `/surat-masuk/${id}` : `/surat-keluar/${id}`);

function Month({ tahun, jenis, bulan, nama, jumlah }: { tahun: number; jenis: 'masuk' | 'keluar'; bulan: number; nama: string; jumlah: number }) {
  const [open, setOpen] = useState(false);
  const q = useQuery({ queryKey: ['arsip-daftar', tahun, jenis, bulan], queryFn: () => api.get<Item[]>(`/arsip/daftar${qs({ tahun, jenis, bulan })}`), enabled: open });
  const id = `arsip-${tahun}-${jenis}-${bulan}`;
  return (
    <li className="border-t border-line first:border-t-0">
      <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}
        className="flex min-h-12 w-full cursor-pointer items-center gap-3 px-1 text-left font-semibold hover:bg-muted">
        {open ? <ChevronDownIcon className="size-5" aria-hidden /> : <ChevronRightIcon className="size-5" aria-hidden />}
        {nama} <span className="ml-auto text-sm font-medium text-muted-foreground">{jumlah} surat</span>
      </button>
      {open && (
        <div id={id} className="pb-4 pl-8">
          {q.isPending ? <Loading rows={1} /> : (
            <ul className="flex flex-col gap-3">
              {(q.data || []).map((r) => (
                <li key={r.id} className="flex min-w-0 flex-col">
                  <Link href={hrefOf(jenis, r.id)} className="font-semibold [overflow-wrap:anywhere]">{r.perihal}</Link>
                  <span className="text-sm text-muted-foreground [overflow-wrap:anywhere]">{r.no_agenda}, {r.nomor || 'belum bernomor'}, {r.pihak}, {fmtDate(r.tanggal)}. {r.dokumen} dokumen.</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </li>
  );
}

/** Hasil penyaringan arsip: tabel di layar lebar, kartu ringkas di ponsel. */
function Results({ ls, params }: { ls: ReturnType<typeof useListState<Arah>>; params: Record<string, string | number> }) {
  const q = useQuery({ queryKey: ['arsip-cari', params], queryFn: () => api.get<{ items: Hit[]; total: number; page: number; pageSize: number }>(`/arsip/cari${qs(params)}`), placeholderData: (p) => p });
  return (
    <Async q={q} isEmpty={(d) => d.items.length === 0} empty={<div className="p-4"><Empty title="Tidak ada surat yang cocok" text="Ubah atau hapus sebagian filter." /></div>}>
      {(d) => (
        <>
          <div className="hidden md:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <SortHead col="tanggal" ls={ls}>Tanggal</SortHead>
                  <SortHead col="perihal" ls={ls}>Perihal dan pihak</SortHead>
                  <SortHead col="nomor" ls={ls}>Nomor</SortHead>
                  <TableHead>Jenis</TableHead>
                  <TableHead className="text-right">Dokumen</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {d.items.map((r) => (
                  <TableRow key={`${r.arah}-${r.id}`}>
                    <TableCell className="whitespace-nowrap">{fmtDate(r.tanggal)}<span className="block"><Badge tone={r.arah === 'masuk' ? 'accent' : 'yellow'}>{r.arah === 'masuk' ? 'Masuk' : 'Keluar'}</Badge></span></TableCell>
                    <TableCell className="max-w-md">
                      <Link href={hrefOf(r.arah, r.id)} className="line-clamp-2 font-semibold text-foreground no-underline hover:underline">{r.perihal}</Link>
                      <span className="block truncate text-muted-foreground">{r.arah === 'masuk' ? 'Dari' : 'Kepada'} {r.pihak}</span>
                    </TableCell>
                    <TableCell><Stamp>{r.no_agenda}</Stamp><span className="block text-sm text-muted-foreground [overflow-wrap:anywhere]">{r.nomor || 'Belum bernomor'}</span></TableCell>
                    <TableCell>{r.jenis}{r.kode_klasifikasi && <span className="block font-mono text-sm text-muted-foreground">{r.kode_klasifikasi}</span>}</TableCell>
                    <TableCell className="text-right tabular-nums">{r.dokumen}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <ul className="flex flex-col divide-y divide-line md:hidden">
            {d.items.map((r) => (
              <li key={`${r.arah}-${r.id}`} className="flex min-w-0 flex-col gap-1 p-4">
                <span className="flex flex-wrap items-center gap-2 text-sm"><Badge tone={r.arah === 'masuk' ? 'accent' : 'yellow'}>{r.arah === 'masuk' ? 'Masuk' : 'Keluar'}</Badge>{fmtDate(r.tanggal)} · {r.jenis}</span>
                <Link href={hrefOf(r.arah, r.id)} className="font-semibold [overflow-wrap:anywhere]">{r.perihal}</Link>
                <span className="text-sm text-muted-foreground [overflow-wrap:anywhere]">{r.nomor || r.no_agenda} · {r.pihak}</span>
              </li>
            ))}
          </ul>
          <div className="border-t border-line p-4"><PagerFull page={d.page} pageSize={d.pageSize} total={d.total} onPage={(p) => ls.set({ halaman: p })} onSize={(n) => ls.set({ baris: n })} /></div>
        </>
      )}
    </Async>
  );
}

/**
 * Arsip surat. Tanpa filter: tersusun menurut tahun dan bulan seperti lemari arsip. Dengan filter (tahun, bulan,
 * rentang tanggal, jenis, klasifikasi, sifat, instansi, kata kunci): daftar surat masuk dan keluar yang cocok.
 */
export function ArchivePage() {
  const ls = useListState<Arah>('semua', { sort: 'tanggal', dir: 'desc' });
  const { view, q, page, size, sort, dir, filters, set } = ls;
  const tree = useQuery({ queryKey: ['arsip'], queryFn: () => api.get<Year[]>('/arsip') });
  const jenisList = useRefValues('jenis_surat', REF_KATEGORI.jenis_surat.defaults);
  const sifatList = useRefValues('sifat', SIFAT);
  const [f, setF] = useState({ ...EMPTY_F, ...filters });
  const years = (tree.data || []).map((y) => y.tahun);
  const active = (Object.keys(EMPTY_F) as (keyof typeof EMPTY_F)[]).filter((k) => filters[k]);
  const searching = Boolean(q || view !== 'semua' || active.length);
  const params = {
    arah: view === 'semua' ? '' : view, q, page, pageSize: size, sort, dir,
    tahun: filters.tahun, bulan: filters.bulan, from: filters.dari, to: filters.sampai,
    jenis: filters.jenis, klasifikasi: filters.klasifikasi, sifat: filters.sifat, instansi: filters.instansi,
  };
  const put = (k: keyof typeof EMPTY_F) => (e: { target: { value: string } }) => setF((s) => ({ ...s, [k]: e.target.value }));
  return (
    <Page wide>
      <PageHeader title="Arsip Surat" intro="Saring arsip menurut tahun, bulan, jenis surat, klasifikasi, sifat, atau instansi. Tanpa filter, surat tersusun menurut tahun dan bulan." />
      <Panel>
        <div className="flex flex-col gap-3 border-b border-line p-4 xl:flex-row xl:items-center xl:justify-between">
          <FilterButtons label="Arah surat" value={view} onChange={(v) => set({ tampil: v })}
            options={[{ value: 'semua', label: 'Semua surat' }, { value: 'masuk', label: 'Surat masuk' }, { value: 'keluar', label: 'Surat keluar' }]} />
          <div className="flex flex-wrap items-center gap-2">
            <SearchForm value={q} onSearch={(v) => set({ q: v })} label="Cari di arsip" placeholder="Nomor, perihal, atau pihak" className="w-full sm:w-80" />
            <FilterPanel count={active.length} onReset={() => { setF(EMPTY_F); set({ ...EMPTY_F }); }} onApply={() => set({ ...f })}>
              <Field label="Tahun">{(p) => <NativeSelect {...p} value={f.tahun} onChange={put('tahun')}><option value="">Semua tahun</option>{years.map((y) => <option key={y} value={y}>{y}</option>)}</NativeSelect>}</Field>
              <Field label="Bulan">{(p) => <NativeSelect {...p} value={f.bulan} onChange={put('bulan')}><option value="">Semua bulan</option>{BULAN.map((b, i) => <option key={b} value={i + 1}>{b}</option>)}</NativeSelect>}</Field>
              <Field label="Dari tanggal">{(p) => <Input {...p} type="date" value={f.dari} onChange={put('dari')} />}</Field>
              <Field label="Sampai tanggal">{(p) => <Input {...p} type="date" value={f.sampai} onChange={put('sampai')} />}</Field>
              <Field label="Jenis surat">{(p) => <NativeSelect {...p} value={f.jenis} onChange={put('jenis')}><option value="">Semua jenis</option>{jenisList.map((x) => <option key={x}>{x}</option>)}</NativeSelect>}</Field>
              <Field label="Sifat">{(p) => <NativeSelect {...p} value={f.sifat} onChange={put('sifat')}><option value="">Semua sifat</option>{sifatList.map((x) => <option key={x}>{x}</option>)}</NativeSelect>}</Field>
              <KlasifikasiField className="sm:col-span-2" value={f.klasifikasi} onChange={(v) => setF((s) => ({ ...s, klasifikasi: v }))} hint="Kosongkan untuk semua klasifikasi." />
              <Field className="sm:col-span-2" label="Instansi atau unit kerja" hint="Pengirim (surat masuk) atau tujuan (surat keluar).">{(p) => <Input {...p} value={f.instansi} onChange={put('instansi')} />}</Field>
            </FilterPanel>
          </div>
        </div>
        {active.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3">
            {active.map((k) => (
              <Button key={k} size="sm" variant="outline" className="h-8 rounded-full" onClick={() => { setF((s) => ({ ...s, [k]: '' })); set({ [k]: '' }); }} aria-label={`Hapus filter ${FILTER_LABEL[k]}`}>
                {FILTER_LABEL[k]}: {k === 'bulan' ? BULAN[Number(filters[k]) - 1] : filters[k]} <XIcon aria-hidden />
              </Button>
            ))}
            <Button size="sm" variant="ghost" className="h-8" onClick={() => { setF(EMPTY_F); set({ ...EMPTY_F, q: '', tampil: 'semua' }); }}>Hapus semua</Button>
          </div>
        )}
        {searching ? <Results ls={ls} params={params} /> : (
          <div className="p-4 text-sm text-muted-foreground">Pilih arah surat, ketik kata kunci, atau pakai Filter untuk menyaring. Di bawah ini arsip menurut tahun dan bulan.</div>
        )}
      </Panel>
      {!searching && (
        <Async q={tree} empty={<Empty title="Arsip masih kosong" text="Surat yang dicatat akan tersusun otomatis di sini." />}>
          {(ys) => ys.map((y) => (
            <Section key={y.tahun} title={`Tahun ${y.tahun}`}>
              <div className="grid gap-5 md:grid-cols-2">
                {([['masuk', 'Surat masuk', y.masuk], ['keluar', 'Surat keluar', y.keluar]] as const).map(([jenis, label, months]) => (
                  <Card key={jenis}><CardContent className="flex flex-col gap-2">
                    <h3 className="text-lg font-bold">{label}</h3>
                    {months.every((m) => m.jumlah === 0) ? <p className="text-muted-foreground">Tidak ada surat.</p> : (
                      <ul>{months.filter((m) => m.jumlah > 0).map((m) => <Month key={m.bulan} tahun={y.tahun} jenis={jenis} {...m} />)}</ul>
                    )}
                  </CardContent></Card>
                ))}
              </div>
            </Section>
          ))}
        </Async>
      )}
    </Page>
  );
}

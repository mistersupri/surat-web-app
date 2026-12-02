'use client';
import { useState } from 'react';
import Link from 'next/link';
import { PlusIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { ActionDialog } from '@/components/app/action-dialog';
import { BulkBar, SelectAll, SelectRow, useBulkAction, useSelection, type Selection } from '@/components/app/bulk';
import { FilterButtons, SearchForm } from '@/components/app/list-controls';
import { ExportMenu, FilterPanel, ImportButton, PagerFull, SortHead } from '@/components/app/data-table';
import { Field } from '@/components/app/form-field';
import { Input, NativeSelect } from '@/components/ui/input';
import { Combobox } from '@/components/ui/combobox';
import { PRIORITAS } from '@/domain/letter-in';
import { useRefValues } from '@/features/reference/api';
import { Page, PageHeader, Panel } from '@/components/app/page';
import { Async, Empty } from '@/components/app/states';
import { Deadline, Stamp, StatusIn } from '@/components/app/status';
import { useListState, type ListState } from '@/components/app/use-list-state';
import { useUser } from '@/components/app/user-context';
import { can, type PublicUser } from '@/domain/roles';
import { REF_KATEGORI } from '@/domain/reference';
import { KlasifikasiField } from '@/features/reference/pickers';
import { fmtDate } from '@/lib/format';
import { useLettersIn, KEYS, type LetterInRow } from './api';
import { checkDispose, DisposeFields, emptyDispose } from './dialogs';

type View = 'semua' | 'perlu' | 'proses' | 'terlambat' | 'selesai';

const PROSES = 'MENUNGGU_TINJAUAN,PERLU_REVISI,MENUNGGU_DISPOSISI,DIDISPOSISIKAN,SEDANG_DIPROSES,MENUNGGU_KONFIRMASI,MENUNGGU_PERSETUJUAN';

function paramsFor(view: View, user: PublicUser): Record<string, string> {
  if (view === 'perlu') return can.approve(user) ? { status: 'MENUNGGU_DISPOSISI' } : can.manageIn(user) ? { antrian: 'belum_diteruskan' } : can.tinjau(user) ? { antrian: 'tinjau' } : { status: 'MENUNGGU_DISPOSISI' };
  if (view === 'proses') return { status: PROSES };
  if (view === 'terlambat') return { antrian: 'terlambat' };
  if (view === 'selesai') return { status: 'SELESAI,DIARSIPKAN' };
  return {};
}

const position = (l: LetterInRow) => l.pic || (['DITERIMA', 'PERLU_REVISI', 'MENUNGGU_DISPOSISI'].includes(l.status) ? 'Tata Usaha' : l.status === 'MENUNGGU_TINJAUAN' ? 'Penaklik' : '-');
const from = (l: LetterInRow) => [l.asal, l.unit_kerja, l.instansi].filter(Boolean).join(', ');

/** Tabel di layar lebar (pindai banyak surat sekaligus), kartu ringkas di ponsel. */
function LetterTable({ rows, sel, ls }: { rows: LetterInRow[]; sel: Selection | null; ls: ListState }) {
  return (
    <>
      <div className="hidden md:block">
        <Table>
          <TableHeader>
            <TableRow>
              {sel && <TableHead className="w-12 pl-5"><SelectAll sel={sel} /></TableHead>}
              <SortHead col="agenda" ls={ls}>Agenda</SortHead>
              <SortHead col="perihal" ls={ls}>Perihal dan pengirim</SortHead>
              <SortHead col="tgl" ls={ls}>Diterima</SortHead>
              <SortHead col="status" ls={ls}>Status</SortHead>
              <SortHead col="tenggat" ls={ls}>Batas waktu</SortHead>
              <TableHead className="hidden 2xl:table-cell">Sekarang di</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((l) => (
              <TableRow key={l.id} data-state={sel?.has(l.id) ? 'selected' : undefined} className="hover:bg-muted/50">
                {sel && <TableCell className="pl-5"><SelectRow sel={sel} id={l.id} label={l.perihal} /></TableCell>}
                <TableCell className="whitespace-nowrap"><Stamp>{l.no_agenda}</Stamp></TableCell>
                <TableCell className="max-w-sm">
                  <Link href={`/surat-masuk/${l.id}`} className="line-clamp-2 font-semibold text-foreground no-underline hover:underline">{l.perihal}</Link>
                  <span className="block truncate text-muted-foreground">{from(l)} · {l.jenis}{l.sifat !== 'Biasa' ? ` · ${l.sifat}` : ''}</span>
                </TableCell>
                <TableCell className="whitespace-nowrap">{fmtDate(l.tgl_diterima)}</TableCell>
                <TableCell><StatusIn status={l.status} /></TableCell>
                <TableCell><Deadline sla={l.sla} /></TableCell>
                <TableCell className="hidden 2xl:table-cell">{position(l)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <ul className="flex flex-col divide-y divide-line md:hidden">
        {rows.map((l) => (
          <li key={l.id} className="flex gap-3 px-4 py-3" data-state={sel?.has(l.id) ? 'selected' : undefined}>
            {sel && <div className="flex size-11 shrink-0 items-start justify-center pt-0.5 -ml-3 -mr-1"><SelectRow sel={sel} id={l.id} label={l.perihal} /></div>}
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <div className="flex flex-wrap items-center gap-2"><Stamp>{l.no_agenda}</Stamp><StatusIn status={l.status} /></div>
              <Link href={`/surat-masuk/${l.id}`} className="font-semibold text-foreground no-underline">{l.perihal}</Link>
              <p className="truncate text-sm text-muted-foreground">{from(l)}</p>
              <p className="flex flex-wrap gap-x-3 text-sm"><span className="text-muted-foreground">Diterima {fmtDate(l.tgl_diterima)}</span><Deadline sla={l.sla} /></p>
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}

type Bulk = 'teruskan' | 'arsip' | 'disposisi' | 'hapus' | null;

const EMPTY_F = { dari: '', sampai: '', sifat: '', prioritas: '', jenis: '', klasifikasi: '' };

export function LettersInPage() {
  const user = useUser();
  const ls = useListState<View>('semua', { sort: 'agenda', dir: 'desc' });
  const { view, q, page, size, sort, dir, filters, set } = ls;
  const sifatList = useRefValues('sifat', ['Biasa', 'Segera', 'Penting', 'Rahasia']);
  const jenisList = useRefValues('jenis_surat', REF_KATEGORI.jenis_surat.defaults);
  const apiParams = { ...paramsFor(view, user), q, page, pageSize: size, sort, dir, from: filters.dari, to: filters.sampai, sifat: filters.sifat, prioritas: filters.prioritas, jenis: filters.jenis, klasifikasi: filters.klasifikasi };
  const query = useLettersIn(apiParams);
  const rows = query.data?.items || [];
  const leader = can.approve(user);
  const bulkable = can.manageIn(user) || leader;
  const sel = useSelection(rows.map((r) => r.id), `${view}|${q}|${page}|${JSON.stringify(filters)}`);
  const bulk = useBulkAction(KEYS, (id) => rows.find((r) => r.id === id)?.perihal || `Surat ${id}`);
  const [open, setOpen] = useState<Bulk>(null);
  const [disp, setDisp] = useState(emptyDispose());
  const [err, setErr] = useState('');
  const [f, setF] = useState({ ...EMPTY_F, ...filters });
  const close = () => { setOpen(null); setErr(''); };
  const options: { value: View; label: string }[] = [
    { value: 'semua', label: 'Semua' },
    ...(can.manageIn(user) ? [{ value: 'perlu' as View, label: 'Perlu diajukan' }] : can.tinjau(user) ? [{ value: 'perlu' as View, label: 'Menunggu tinjauan saya' }] : can.dispose(user) ? [{ value: 'perlu' as View, label: 'Menunggu disposisi' }] : []),
    { value: 'proses', label: 'Dalam proses' },
    { value: 'terlambat', label: 'Terlambat' },
    { value: 'selesai', label: 'Selesai' },
  ];
  return (
    <Page wide>
      <PageHeader title="Surat Masuk" intro="Surat yang diterima kantor, beserta posisi dan batas waktunya.">
        {can.manageIn(user) && <ImportButton path="/letters-in/impor" title="Impor surat masuk dari Excel" desc="Setiap baris dicatat sebagai surat masuk baru lengkap dengan nomor agenda dan kode lacak." keys={KEYS} />}
        <ExportMenu path="/letters-in" params={apiParams} />
        {can.manageIn(user) && <Button asChild><Link href="/surat-masuk/baru"><PlusIcon aria-hidden /> Catat Surat Masuk</Link></Button>}
      </PageHeader>
      <Panel>
        <div className="flex flex-col gap-3 border-b border-line p-4 xl:flex-row xl:items-center xl:justify-between">
          <FilterButtons label="Tampilkan surat" options={options} value={view} onChange={(v) => set({ tampil: v })} />
          <div className="flex flex-wrap items-center gap-2">
            <SearchForm value={q} onSearch={(v) => set({ q: v })} label="Cari surat masuk" placeholder="Nomor, perihal, atau pengirim" className="sm:w-80" />
            <FilterPanel count={ls.filterCount} onReset={() => { setF(EMPTY_F); set({ ...EMPTY_F }); }} onApply={() => set({ ...f })}>
              <Field label="Diterima dari tanggal">{(p) => <Input {...p} type="date" value={f.dari} onChange={(e) => setF({ ...f, dari: e.target.value })} />}</Field>
              <Field label="Sampai tanggal">{(p) => <Input {...p} type="date" value={f.sampai} onChange={(e) => setF({ ...f, sampai: e.target.value })} />}</Field>
              <Field label="Sifat">{(p) => <NativeSelect {...p} value={f.sifat} onChange={(e) => setF({ ...f, sifat: e.target.value })}><option value="">Semua sifat</option>{sifatList.map((x) => <option key={x}>{x}</option>)}</NativeSelect>}</Field>
              <Field label="Prioritas">{(p) => <NativeSelect {...p} value={f.prioritas} onChange={(e) => setF({ ...f, prioritas: e.target.value })}><option value="">Semua prioritas</option>{PRIORITAS.map((x) => <option key={x}>{x}</option>)}</NativeSelect>}</Field>
              <Field label="Jenis surat">{(p) => <Combobox {...p} value={f.jenis} onChange={(x) => setF({ ...f, jenis: x })} emptyLabel="Semua jenis" placeholder="Semua jenis" options={jenisList.map((x) => ({ value: x }))} searchPlaceholder="Cari jenis surat…" />}</Field>
              <KlasifikasiField value={f.klasifikasi} onChange={(v) => setF({ ...f, klasifikasi: v })} hint="Kosongkan untuk semua klasifikasi." />
            </FilterPanel>
          </div>
        </div>
        <Async q={query} isEmpty={(d) => d.items.length === 0} loadingLabel="Memuat daftar surat…"
          empty={<div className="p-4">{q || view !== 'semua' || ls.filterCount
            ? <Empty title="Tidak ada surat yang cocok" text="Coba kata lain, atau hapus filter." action={<Button variant="outline" size="sm" onClick={() => { setF(EMPTY_F); set({ tampil: 'semua', q: '', ...EMPTY_F }); }}>Tampilkan semua</Button>} />
            : <Empty title="Belum ada surat masuk" text={can.manageIn(user) ? 'Catat surat pertama dengan tombol Catat Surat Masuk, atau impor dari Excel.' : 'Surat yang dicatat Tata Usaha akan tampil di sini.'} />}</div>}>
          {(d) => (
            <div className="flex flex-col">
              <LetterTable rows={d.items} sel={bulkable ? sel : null} ls={ls} />
              <div className="border-t border-line p-4"><PagerFull page={d.page} pageSize={d.pageSize} total={d.total} onPage={(p) => { set({ halaman: p }); window.scrollTo({ top: 0 }); }} onSize={(n) => set({ baris: n })} /></div>
            </div>
          )}
        </Async>
      </Panel>

      <BulkBar sel={sel}>
        {can.manageIn(user) && <Button size="sm" onClick={() => setOpen('teruskan')}>Ajukan untuk ditinjau</Button>}
        {leader && <Button size="sm" onClick={() => { setDisp(emptyDispose()); setOpen('disposisi'); }}>Beri disposisi</Button>}
        {can.manageIn(user) && <Button size="sm" variant="outline" onClick={() => setOpen('arsip')}>Arsipkan</Button>}
        {(can.manageIn(user) || can.admin(user)) && <Button size="sm" variant="destructive" onClick={() => setOpen('hapus')}>Hapus</Button>}
      </BulkBar>
      {bulk.dialog}

      {open === 'teruskan' && (
        <ActionDialog open onOpenChange={(o) => !o && close()} title={`Ajukan ${sel.count} surat untuk ditinjau?`} confirmLabel="Ajukan" pending={bulk.pending}
          description="Penaklik mendapat pemberitahuan untuk meninjau. Surat yang sudah diajukan dilewati."
          onConfirm={async () => { if (await bulk.run('/letters-in/bulk/teruskan', {}, 'diajukan', sel)) close(); }} />
      )}
      {open === 'hapus' && (
        <ActionDialog open danger onOpenChange={(o) => !o && close()} title={`Pindahkan ${sel.count} surat ke tempat sampah?`} confirmLabel="Pindahkan ke Tempat Sampah" pending={bulk.pending}
          description="Surat hilang dari daftar, arsip, dan pencarian, tetapi dapat dipulihkan dari Tempat Sampah. Surat yang sudah diproses hanya dapat dihapus admin."
          onConfirm={async () => { if (await bulk.run('/letters-in/bulk/hapus', {}, 'dipindahkan', sel)) close(); }} />
      )}
      {open === 'arsip' && (
        <ActionDialog open onOpenChange={(o) => !o && close()} title={`Arsipkan ${sel.count} surat?`} confirmLabel="Arsipkan" pending={bulk.pending}
          description="Hanya surat yang sudah selesai yang dapat diarsipkan. Surat lain dilewati dan dilaporkan."
          onConfirm={async () => { if (await bulk.run('/letters-in/bulk/arsipkan', {}, 'diarsipkan', sel)) close(); }} />
      )}
      {open === 'disposisi' && (
        <ActionDialog open onOpenChange={(o) => !o && close()} title={`Beri disposisi untuk ${sel.count} surat`} confirmLabel="Kirim disposisi" pending={bulk.pending} error={err}
          description="Penerima, tindakan, dan instruksi yang sama untuk semua surat terpilih."
          onConfirm={async () => { const e = checkDispose(disp); setErr(e); if (!e && await bulk.run('/letters-in/bulk/disposisi', { ...disp }, 'didisposisikan', sel)) close(); }}>
          <DisposeFields f={disp} setF={setDisp} />
        </ActionDialog>
      )}
    </Page>
  );
}

'use client';
import { useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { PlusIcon, XIcon } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input, NativeSelect, Textarea } from '@/components/ui/input';
import { Combobox } from '@/components/ui/combobox';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { ActionDialog } from '@/components/app/action-dialog';
import { ExportMenu, FilterPanel, ImportButton, PagerFull, SortHead } from '@/components/app/data-table';
import { DeleteDialog } from '@/components/app/delete-dialog';
import { Field } from '@/components/app/form-field';
import { FilterButtons, Pager, SearchForm } from '@/components/app/list-controls';
import { Page, PageHeader, Panel, Section } from '@/components/app/page';
import { Async, Empty, Loading } from '@/components/app/states';
import { Stamp } from '@/components/app/status';
import { useAction } from '@/components/app/use-action';
import { useListState } from '@/components/app/use-list-state';
import { useUser } from '@/components/app/user-context';
import { BULAN } from '@/domain/calendar';
import { SIFAT } from '@/domain/letter-in';
import { REF_KATEGORI } from '@/domain/reference';
import { can } from '@/domain/roles';
import { useRefValues } from '@/features/reference/api';
import { KlasifikasiField } from '@/features/reference/pickers';
import { api, qs } from '@/lib/api-client';
import { fmtDate, fmtDateTime } from '@/lib/format';

interface Berkas { id: number; nomor: string; judul: string; kode_klasifikasi: string | null; tahun: number; lokasi: string | null; keterangan: string | null; aktif: boolean; jumlah_isi: number }
interface Isi { id: number; arah: 'masuk' | 'keluar'; letter_id: number; urutan: number; keterangan: string | null; no_agenda: string; nomor: string | null; perihal: string; jenis: string; tanggal: string; pihak: string }
interface Hit { arah: 'masuk' | 'keluar'; id: number; dibuat: string; no_agenda: string; nomor: string | null; perihal: string; pihak: string; tanggal: string; jenis: string; kode_klasifikasi: string | null; sifat: string; status: string; dokumen: number }
interface Pg<T> { items: T[]; total: number; page: number; pageSize: number }

const KEYS = ['arsip-berkas', 'arsip-isi', 'arsip-cari'];
const hrefOf = (arah: 'masuk' | 'keluar', id: number) => (arah === 'masuk' ? `/surat-masuk/${id}` : `/surat-keluar/${id}`);
const KATEGORI = { masuk: 'Surat masuk', keluar: 'Surat keluar' } as const;
const KategoriBadge = ({ arah }: { arah: 'masuk' | 'keluar' }) => <Badge tone={arah === 'masuk' ? 'accent' : 'yellow'}>{KATEGORI[arah]}</Badge>;

/**
 * Arsip dalam tiga bagian: daftar berkas (map arsip), daftar isi berkas (surat di dalam satu berkas, lengkap dengan kategori
 * suratnya), dan tabel seluruh surat (masuk dan keluar bersama). Tiap bagian punya impor dan ekspor sendiri.
 */
export function ArchivePage() {
  const user = useUser();
  const manage = can.archive(user);
  const [open, setOpen] = useState<number | null>(null);
  return (
    <Page wide>
      <PageHeader title="Arsip" intro="Susun surat ke dalam berkas arsip, lihat isi tiap berkas, dan telusuri seluruh surat masuk dan keluar dalam satu tabel." />
      <BerkasSection manage={manage} open={open} onOpen={setOpen} />
      <IsiSection manage={manage} berkasId={open} onClose={() => setOpen(null)} />
      <SuratSection />
    </Page>
  );
}

/* ---------- 1. Daftar berkas ---------- */

function BerkasSection({ manage, open, onOpen }: { manage: boolean; open: number | null; onOpen: (id: number | null) => void }) {
  const [q, setQ] = useState('');
  const [tahun, setTahun] = useState('');
  const [view, setView] = useState<'aktif' | 'semua'>('semua');
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(10);
  const [edit, setEdit] = useState<Berkas | 'baru' | null>(null);
  const [del, setDel] = useState<Berkas | null>(null);
  const params = { q, tahun, aktif: view === 'aktif' ? '1' : '', page, pageSize: size };
  const list = useQuery({ queryKey: ['arsip-berkas', params], queryFn: () => api.get<Pg<Berkas>>(`/arsip/berkas${qs(params)}`), placeholderData: (p) => p });
  const years = Array.from({ length: 8 }, (_, i) => new Date().getFullYear() - i);
  return (
    <Section title="Daftar berkas" id="berkas" intro="Berkas adalah map arsip: nomor, judul, klasifikasi, tahun, dan lokasi simpannya."
      action={(
        <div className="no-print flex flex-wrap gap-2">
          {manage && <ImportButton label="Impor Berkas" path="/arsip/berkas/impor" title="Impor daftar berkas dari Excel" desc="Kolom: Nomor berkas, Judul, Tahun, Klasifikasi, Lokasi simpan, Keterangan. Berkas dengan tahun dan nomor yang sama diperbarui." keys={KEYS} />}
          <ExportMenu label="Ekspor Berkas" path="/arsip/berkas" params={{ q, tahun, aktif: params.aktif }} />
          {manage && <Button onClick={() => setEdit('baru')}><PlusIcon aria-hidden /> Tambah Berkas</Button>}
        </div>
      )}>
      <Panel>
        <div className="flex flex-col gap-3 border-b border-line p-4 lg:flex-row lg:items-center lg:justify-between">
          <FilterButtons label="Tampilkan berkas" value={view} onChange={(v) => { setView(v as 'aktif' | 'semua'); setPage(1); }} options={[{ value: 'semua', label: 'Semua' }, { value: 'aktif', label: 'Masih terbuka' }]} />
          <div className="flex flex-wrap items-center gap-2">
            <NativeSelect aria-label="Tahun berkas" className="w-36" value={tahun} onChange={(e) => { setTahun(e.target.value); setPage(1); }}><option value="">Semua tahun</option>{years.map((y) => <option key={y} value={y}>{y}</option>)}</NativeSelect>
            <SearchForm value={q} onSearch={(v) => { setQ(v); setPage(1); }} label="Cari berkas" placeholder="Nomor, judul, atau lokasi" className="sm:w-72" />
          </div>
        </div>
        <Async q={list} isEmpty={(d) => d.items.length === 0} empty={<div className="p-4"><Empty title={q || tahun ? 'Tidak ada berkas yang cocok' : 'Belum ada berkas'} text={manage ? 'Tambahkan berkas satu per satu, atau impor daftar berkas dari Excel.' : 'Tata Usaha atau penaklik menyusun berkas arsip.'} /></div>}>
          {(d) => (
            <>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Nomor</TableHead>
                    <TableHead>Judul berkas</TableHead>
                    <TableHead className="hidden md:table-cell">Klasifikasi</TableHead>
                    <TableHead className="hidden sm:table-cell">Tahun</TableHead>
                    <TableHead className="hidden lg:table-cell">Lokasi simpan</TableHead>
                    <TableHead className="text-right">Surat</TableHead>
                    <TableHead className="text-right"><span className="sr-only">Tindakan</span></TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {d.items.map((b) => (
                    <TableRow key={b.id} data-state={open === b.id ? 'selected' : undefined}>
                      <TableCell className="whitespace-nowrap"><Stamp>{b.nomor}</Stamp></TableCell>
                      <TableCell className="max-w-md"><span className="flex flex-wrap items-center gap-2 font-semibold [overflow-wrap:anywhere]">{b.judul}{!b.aktif && <Badge tone="late">Ditutup</Badge>}</span>{b.keterangan && <span className="block truncate text-muted-foreground">{b.keterangan}</span>}</TableCell>
                      <TableCell className="hidden font-mono md:table-cell">{b.kode_klasifikasi || '-'}</TableCell>
                      <TableCell className="hidden sm:table-cell">{b.tahun}</TableCell>
                      <TableCell className="hidden lg:table-cell">{b.lokasi || '-'}</TableCell>
                      <TableCell className="text-right tabular-nums">{b.jumlah_isi}</TableCell>
                      <TableCell className="text-right">
                        <span className="inline-flex flex-wrap justify-end gap-2">
                          <Button size="sm" variant={open === b.id ? 'default' : 'outline'} onClick={() => { onOpen(b.id); document.getElementById('isi')?.scrollIntoView({ behavior: 'smooth' }); }} aria-label={`Lihat isi berkas ${b.nomor}`}>Isi</Button>
                          {manage && <Button size="sm" variant="outline" onClick={() => setEdit(b)} aria-label={`Ubah berkas ${b.nomor}`}>Ubah</Button>}
                          {manage && <Button size="sm" variant="destructive" onClick={() => setDel(b)} aria-label={`Hapus berkas ${b.nomor}`}>Hapus</Button>}
                        </span>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <div className="border-t border-line p-4"><PagerFull page={d.page} pageSize={d.pageSize} total={d.total} onPage={setPage} onSize={(n) => { setSize(n); setPage(1); }} /></div>
            </>
          )}
        </Async>
      </Panel>
      {edit && <BerkasDialog item={edit === 'baru' ? null : edit} onClose={() => setEdit(null)} />}
      {del && (
        <DeleteDialog open onOpenChange={(o) => !o && setDel(null)} title={`Hapus berkas ${del.nomor}?`} path={`/arsip/berkas/${del.id}`} keys={KEYS} success="Berkas sudah dihapus."
          description={`Hanya berkas yang dihapus. ${del.jumlah_isi ? `${del.jumlah_isi} surat di dalamnya tetap ada di Surat Masuk dan Surat Keluar.` : 'Surat tidak terpengaruh.'} Untuk menyimpan berkas tanpa memakainya lagi, pakai Ubah lalu hilangkan centang "Masih terbuka".`}
          onDone={() => open === del.id && onOpen(null)} />
      )}
    </Section>
  );
}

function BerkasDialog({ item, onClose }: { item: Berkas | null; onClose: () => void }) {
  const [v, setV] = useState({ nomor: item?.nomor || '', judul: item?.judul || '', tahun: String(item?.tahun || new Date().getFullYear()), kode_klasifikasi: item?.kode_klasifikasi || '', lokasi: item?.lokasi || '', keterangan: item?.keterangan || '', aktif: item?.aktif ?? true });
  const [err, setErr] = useState('');
  const save = useAction(() => (item ? api.put(`/arsip/berkas/${item.id}`, v) : api.post('/arsip/berkas', v)), { success: item ? 'Berkas disimpan.' : 'Berkas ditambahkan.', keys: KEYS, onDone: onClose });
  const put = (k: 'nomor' | 'judul' | 'tahun' | 'lokasi' | 'keterangan') => (e: { target: { value: string } }) => setV((s) => ({ ...s, [k]: e.target.value }));
  return (
    <ActionDialog open onOpenChange={(o) => !o && onClose()} title={item ? `Ubah berkas ${item.nomor}` : 'Tambah berkas'} error={err || save.error?.message} confirmLabel={item ? 'Simpan perubahan' : 'Tambah berkas'} pending={save.isPending}
      onConfirm={() => { if (!v.nomor.trim() || !v.judul.trim()) return setErr('Nomor dan judul berkas wajib diisi.'); setErr(''); save.mutate(); }}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Nomor berkas" required>{(p) => <Input {...p} value={v.nomor} onChange={put('nomor')} />}</Field>
        <Field label="Tahun" required>{(p) => <Input {...p} type="number" inputMode="numeric" value={v.tahun} onChange={put('tahun')} />}</Field>
        <Field className="sm:col-span-2" label="Judul berkas" required>{(p) => <Input {...p} value={v.judul} onChange={put('judul')} />}</Field>
        <KlasifikasiField className="sm:col-span-2" value={v.kode_klasifikasi} onChange={(x) => setV((s) => ({ ...s, kode_klasifikasi: x }))} hint="Kode klasifikasi arsip untuk isi berkas ini." />
        <Field className="sm:col-span-2" label="Lokasi simpan" hint="Contoh: Lemari A, rak 2, boks 5.">{(p) => <Input {...p} value={v.lokasi} onChange={put('lokasi')} />}</Field>
        <Field className="sm:col-span-2" label="Keterangan">{(p) => <Textarea {...p} rows={2} value={v.keterangan} onChange={put('keterangan')} />}</Field>
        {item && <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm sm:col-span-2"><Checkbox checked={v.aktif} onCheckedChange={(c) => setV((s) => ({ ...s, aktif: c === true }))} /> Masih terbuka (belum ditutup)</label>}
      </div>
    </ActionDialog>
  );
}

/* ---------- 2. Daftar isi berkas ---------- */

function IsiSection({ manage, berkasId, onClose }: { manage: boolean; berkasId: number | null; onClose: () => void }) {
  const q = useQuery({
    queryKey: ['arsip-isi', berkasId], enabled: berkasId != null,
    queryFn: () => api.get<{ berkas: Berkas; isi: Isi[] }>(`/arsip/berkas/${berkasId}`),
  });
  const [adding, setAdding] = useState(false);
  const [del, setDel] = useState<Isi | null>(null);
  const b = q.data?.berkas;
  const isi = q.data?.isi || [];
  return (
    <Section title={b ? `Daftar isi berkas ${b.nomor}` : 'Daftar isi berkas'} id="isi" intro={b ? `${b.judul} · ${b.tahun}${b.lokasi ? ` · ${b.lokasi}` : ''}` : 'Pilih "Isi" pada salah satu berkas di atas untuk melihat surat di dalamnya.'}
      action={(
        <div className="no-print flex flex-wrap gap-2">
          {manage && <ImportButton label="Impor Isi Berkas" path="/arsip/berkas/impor-isi" title="Impor isi berkas dari Excel" desc="Kolom: Nomor berkas, Tahun, Kategori (Surat masuk atau Surat keluar), No. agenda atau Nomor surat, Keterangan. Berkas harus sudah ada." keys={KEYS} />}
          <ExportMenu label="Ekspor Isi Berkas" path={b ? `/arsip/berkas/${b.id}` : '/arsip/berkas/isi'} params={{}} />
          {manage && b && <Button onClick={() => setAdding(true)}><PlusIcon aria-hidden /> Tambah Surat</Button>}
          {b && <Button variant="outline" onClick={onClose}><XIcon aria-hidden /> Tutup</Button>}
        </div>
      )}>
      <Panel>
        {berkasId == null ? <div className="p-4"><Empty compact title="Belum ada berkas dipilih" text="Tombol Ekspor di atas mengunduh isi seluruh berkas." /></div> : q.isPending ? <div className="p-4"><Loading rows={2} /></div> : isi.length === 0 ? (
          <div className="p-4"><Empty compact title="Berkas ini belum berisi surat" text={manage ? 'Tambahkan surat masuk atau keluar dengan tombol Tambah Surat, atau impor dari Excel.' : undefined} /></div>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-14 pl-5">No.</TableHead>
                <TableHead>Kategori surat</TableHead>
                <TableHead>Nomor surat</TableHead>
                <TableHead className="hidden md:table-cell">Tanggal</TableHead>
                <TableHead>Perihal</TableHead>
                {manage && <TableHead className="text-right"><span className="sr-only">Tindakan</span></TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {isi.map((x, i) => (
                <TableRow key={x.id}>
                  <TableCell className="pl-5 tabular-nums">{i + 1}</TableCell>
                  <TableCell><KategoriBadge arah={x.arah} /><span className="block text-sm text-muted-foreground">{x.jenis}</span></TableCell>
                  <TableCell><Stamp>{x.no_agenda}</Stamp><span className="block text-sm text-muted-foreground [overflow-wrap:anywhere]">{x.nomor || 'Belum bernomor'}</span></TableCell>
                  <TableCell className="hidden whitespace-nowrap md:table-cell">{fmtDate(x.tanggal)}</TableCell>
                  <TableCell className="max-w-md"><Link href={hrefOf(x.arah, x.letter_id)} className="line-clamp-2 font-semibold text-foreground no-underline hover:underline">{x.perihal}</Link><span className="block truncate text-muted-foreground">{x.pihak}{x.keterangan ? ` · ${x.keterangan}` : ''}</span></TableCell>
                  {manage && <TableCell className="text-right"><Button size="sm" variant="outline" onClick={() => setDel(x)} aria-label={`Keluarkan ${x.no_agenda} dari berkas`}>Keluarkan</Button></TableCell>}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Panel>
      {adding && b && <AddIsiDialog berkas={b} onClose={() => setAdding(false)} />}
      {del && b && (
        <DeleteDialog open onOpenChange={(o) => !o && setDel(null)} title="Keluarkan surat dari berkas?" path={`/arsip/berkas/${b.id}/isi/${del.id}`} keys={KEYS} confirmLabel="Keluarkan" success="Surat dikeluarkan dari berkas."
          description={`${del.no_agenda}: ${del.perihal}. Suratnya sendiri tidak dihapus, hanya dikeluarkan dari berkas ini.`} />
      )}
    </Section>
  );
}

interface SuratPilihan { arah: 'masuk' | 'keluar'; id: number; no_agenda: string; nomor: string | null; perihal: string; tanggal: string; jenis: string; sudah: boolean }
const ISI_SIZE = 10;

/**
 * Pilih surat untuk dimasukkan ke berkas. Daftar langsung terisi (surat yang belum ada di berkas lebih dulu, terbaru di atas),
 * 10 per halaman; kata kunci menyaringnya. Pilihan tetap diingat saat pindah halaman atau mengganti kata kunci.
 */
function AddIsiDialog({ berkas, onClose }: { berkas: Berkas; onClose: () => void }) {
  const [text, setText] = useState('');
  const [page, setPage] = useState(1);
  const [chosen, setChosen] = useState<Record<string, { arah: 'masuk' | 'keluar'; id: number }>>({});
  const [err, setErr] = useState('');
  const kata = text.trim();
  const found = useQuery({
    queryKey: ['arsip-cari-surat', berkas.id, kata, page], enabled: kata.length === 0 || kata.length >= 2, placeholderData: (p) => p,
    queryFn: () => api.get<{ items: SuratPilihan[]; total: number; page: number; pageSize: number }>(`/arsip/berkas/${berkas.id}/isi${qs({ q: kata, page, pageSize: ISI_SIZE })}`),
  });
  const save = useAction(() => api.post<{ ditambah: number }>(`/arsip/berkas/${berkas.id}/isi`, { items: Object.values(chosen) }), { success: (r) => `${r.ditambah} surat dimasukkan ke berkas.`, keys: KEYS, onDone: onClose });
  const n = Object.keys(chosen).length;
  const rows = found.data?.items ?? [];
  return (
    <ActionDialog open onOpenChange={(o) => !o && onClose()} title={`Tambah surat ke berkas ${berkas.nomor}`} error={err || save.error?.message} confirmLabel={n ? `Masukkan ${n} Surat` : 'Masukkan Surat'} pending={save.isPending}
      description="Centang surat masuk atau keluar yang termasuk berkas ini. Cari menurut nomor agenda, nomor surat, perihal, atau pengirim untuk mempersempit."
      onConfirm={() => { if (!n) return setErr('Pilih minimal satu surat.'); setErr(''); save.mutate(); }}>
      <SearchForm value={text} onSearch={(v) => { setText(v); setPage(1); }} label="Cari surat" placeholder="Kosong: semua surat. Kata kunci minimal 2 huruf" />
      {kata.length === 1 ? <p className="text-sm text-muted-foreground">Ketik minimal 2 huruf untuk mencari.</p> : found.isPending ? <Loading rows={4} /> : rows.length === 0 ? <p className="text-sm text-muted-foreground">{kata ? 'Tidak ada surat yang cocok.' : 'Belum ada surat yang dapat Anda masukkan.'}</p> : (
        <div className="flex flex-col gap-3">
          <ul className="flex flex-col divide-y divide-line overflow-hidden rounded-xl border border-border">
            {rows.map((x) => {
              const k = `${x.arah}:${x.id}`;
              return (
                <li key={k}>
                  <label className="flex min-h-11 cursor-pointer items-start gap-3 px-3 py-2 text-sm hover:bg-muted">
                    <Checkbox disabled={x.sudah} checked={x.sudah || Boolean(chosen[k])} onCheckedChange={() => setChosen((c) => { const y = { ...c }; if (y[k]) delete y[k]; else y[k] = { arah: x.arah, id: x.id }; return y; })} />
                    <span className="flex min-w-0 flex-col"><span className="flex flex-wrap items-center gap-2"><KategoriBadge arah={x.arah} /><span className="font-semibold">{x.no_agenda}</span>{x.sudah && <span className="text-muted-foreground">sudah di berkas</span>}</span><span className="[overflow-wrap:anywhere]">{x.perihal}</span><span className="text-muted-foreground">{x.nomor || 'Belum bernomor'} · {fmtDate(x.tanggal)} · {x.jenis}</span></span>
                  </label>
                </li>
              );
            })}
          </ul>
          <Pager page={found.data?.page ?? page} pageSize={ISI_SIZE} total={found.data?.total ?? 0} onPage={setPage} />
        </div>
      )}
      {n > 0 && <p className="text-sm font-semibold" aria-live="polite">{n} surat dipilih{n > rows.filter((x) => chosen[`${x.arah}:${x.id}`]).length ? ' (termasuk di halaman lain)' : ''}.</p>}
    </ActionDialog>
  );
}

/* ---------- 3. Tabel surat ---------- */

const EMPTY_F = { tahun: '', bulan: '', dari: '', sampai: '', kategori: '', jenis: '', klasifikasi: '', sifat: '', instansi: '' };
const FILTER_LABEL: Record<keyof typeof EMPTY_F, string> = { tahun: 'Tahun', bulan: 'Bulan', dari: 'Dari', sampai: 'Sampai', kategori: 'Kategori', jenis: 'Jenis', klasifikasi: 'Klasifikasi', sifat: 'Sifat', instansi: 'Instansi' };

function SuratSection() {
  const ls = useListState<'semua'>('semua', { sort: 'dibuat', dir: 'desc' });
  const { q, page, size, sort, dir, filters, set } = ls;
  const jenisList = useRefValues('jenis_surat', REF_KATEGORI.jenis_surat.defaults);
  const sifatList = useRefValues('sifat', SIFAT);
  const [f, setF] = useState({ ...EMPTY_F, ...filters });
  const years = Array.from({ length: 8 }, (_, i) => new Date().getFullYear() - i);
  const active = (Object.keys(EMPTY_F) as (keyof typeof EMPTY_F)[]).filter((k) => filters[k]);
  const params = {
    arah: filters.kategori, q, page, pageSize: size, sort, dir, tahun: filters.tahun, bulan: filters.bulan, from: filters.dari, to: filters.sampai,
    jenis: filters.jenis, klasifikasi: filters.klasifikasi, sifat: filters.sifat, instansi: filters.instansi,
  };
  const list = useQuery({ queryKey: ['arsip-cari', params], queryFn: () => api.get<Pg<Hit>>(`/arsip/cari${qs(params)}`), placeholderData: (p) => p });
  const put = (k: keyof typeof EMPTY_F) => (e: { target: { value: string } }) => setF((s) => ({ ...s, [k]: e.target.value }));
  return (
    <Section title="Tabel surat" id="surat" intro="Seluruh surat masuk dan keluar dalam satu tabel. Timestamp adalah waktu surat dicatat di aplikasi."
      action={<div className="no-print"><ExportMenu label="Ekspor Tabel Surat" path="/arsip/cari" params={params} /></div>}>
      <Panel>
        <div className="flex flex-col gap-3 border-b border-line p-4 xl:flex-row xl:items-center xl:justify-between">
          <SearchForm value={q} onSearch={(v) => set({ q: v })} label="Cari di arsip" placeholder="Nomor, perihal, atau pihak" className="w-full sm:w-80" />
          <FilterPanel count={active.length} onReset={() => { setF(EMPTY_F); set({ ...EMPTY_F }); }} onApply={() => set({ ...f })}>
            <Field label="Kategori surat">{(p) => <NativeSelect {...p} value={f.kategori} onChange={put('kategori')}><option value="">Surat masuk dan keluar</option><option value="masuk">Surat masuk</option><option value="keluar">Surat keluar</option></NativeSelect>}</Field>
            <Field label="Jenis surat">{(p) => <Combobox {...p} value={f.jenis} onChange={(x) => put('jenis')({ target: { value: x } })} emptyLabel="Semua jenis" placeholder="Semua jenis" options={jenisList.map((x) => ({ value: x }))} searchPlaceholder="Cari jenis surat…" />}</Field>
            <Field label="Tahun">{(p) => <NativeSelect {...p} value={f.tahun} onChange={put('tahun')}><option value="">Semua tahun</option>{years.map((y) => <option key={y} value={y}>{y}</option>)}</NativeSelect>}</Field>
            <Field label="Bulan">{(p) => <NativeSelect {...p} value={f.bulan} onChange={put('bulan')}><option value="">Semua bulan</option>{BULAN.map((b, i) => <option key={b} value={i + 1}>{b}</option>)}</NativeSelect>}</Field>
            <Field label="Dari tanggal">{(p) => <Input {...p} type="date" value={f.dari} onChange={put('dari')} />}</Field>
            <Field label="Sampai tanggal">{(p) => <Input {...p} type="date" value={f.sampai} onChange={put('sampai')} />}</Field>
            <Field label="Sifat">{(p) => <NativeSelect {...p} value={f.sifat} onChange={put('sifat')}><option value="">Semua sifat</option>{sifatList.map((x) => <option key={x}>{x}</option>)}</NativeSelect>}</Field>
            <KlasifikasiField value={f.klasifikasi} onChange={(v) => setF((s) => ({ ...s, klasifikasi: v }))} hint="Kosongkan untuk semua klasifikasi." />
            <Field className="sm:col-span-2" label="Instansi atau unit kerja" hint="Pengirim (surat masuk) atau tujuan (surat keluar).">{(p) => <Input {...p} value={f.instansi} onChange={put('instansi')} />}</Field>
          </FilterPanel>
        </div>
        {active.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3">
            {active.map((k) => (
              <Button key={k} size="sm" variant="outline" className="h-8 rounded-full" onClick={() => { setF((s) => ({ ...s, [k]: '' })); set({ [k]: '' }); }} aria-label={`Hapus filter ${FILTER_LABEL[k]}`}>
                {FILTER_LABEL[k]}: {k === 'bulan' ? BULAN[Number(filters[k]) - 1] : k === 'kategori' ? KATEGORI[filters[k] as 'masuk' | 'keluar'] : filters[k]} <XIcon aria-hidden />
              </Button>
            ))}
            <Button size="sm" variant="ghost" className="h-8" onClick={() => { setF(EMPTY_F); set({ ...EMPTY_F, q: '' }); }}>Hapus semua</Button>
          </div>
        )}
        <Async q={list} isEmpty={(d) => d.items.length === 0} empty={<div className="p-4"><Empty title="Tidak ada surat yang cocok" text="Ubah atau hapus sebagian filter." /></div>}>
          {(d) => (
            <>
              <div className="hidden md:block">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <SortHead col="dibuat" ls={ls}>Timestamp</SortHead>
                      <SortHead col="nomor" ls={ls}>Nomor surat</SortHead>
                      <SortHead col="jenis" ls={ls}>Jenis surat</SortHead>
                      <SortHead col="tanggal" ls={ls}>Tanggal surat</SortHead>
                      <SortHead col="perihal" ls={ls}>Perihal</SortHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {d.items.map((r) => (
                      <TableRow key={`${r.arah}-${r.id}`}>
                        <TableCell className="whitespace-nowrap text-muted-foreground">{fmtDateTime(r.dibuat)}</TableCell>
                        <TableCell><span className="flex flex-wrap items-center gap-2"><KategoriBadge arah={r.arah} /><Stamp>{r.no_agenda}</Stamp></span><span className="block text-sm [overflow-wrap:anywhere]">{r.nomor || <span className="text-muted-foreground">Belum bernomor</span>}</span></TableCell>
                        <TableCell>{r.jenis}{r.kode_klasifikasi && <span className="block font-mono text-sm text-muted-foreground">{r.kode_klasifikasi}</span>}</TableCell>
                        <TableCell className="whitespace-nowrap">{fmtDate(r.tanggal)}</TableCell>
                        <TableCell className="max-w-md"><Link href={hrefOf(r.arah, r.id)} className="line-clamp-2 font-semibold text-foreground no-underline hover:underline">{r.perihal}</Link><span className="block truncate text-muted-foreground">{r.arah === 'masuk' ? 'Dari' : 'Kepada'} {r.pihak}</span></TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
              <ul className="flex flex-col divide-y divide-line md:hidden">
                {d.items.map((r) => (
                  <li key={`${r.arah}-${r.id}`} className="flex min-w-0 flex-col gap-1 p-4">
                    <span className="flex flex-wrap items-center gap-2 text-sm"><KategoriBadge arah={r.arah} />{fmtDate(r.tanggal)} · {r.jenis}</span>
                    <Link href={hrefOf(r.arah, r.id)} className="font-semibold [overflow-wrap:anywhere]">{r.perihal}</Link>
                    <span className="text-sm text-muted-foreground [overflow-wrap:anywhere]">{r.nomor || r.no_agenda} · {r.pihak}</span>
                    <span className="text-xs text-muted-foreground">Dicatat {fmtDateTime(r.dibuat)}</span>
                  </li>
                ))}
              </ul>
              <div className="border-t border-line p-4"><PagerFull page={d.page} pageSize={d.pageSize} total={d.total} onPage={(p) => set({ halaman: p })} onSize={(n) => set({ baris: n })} /></div>
            </>
          )}
        </Async>
      </Panel>
    </Section>
  );
}

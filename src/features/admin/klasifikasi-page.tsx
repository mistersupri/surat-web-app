'use client';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { PlusIcon } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input, Textarea } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { DeleteDialog } from '@/components/app/delete-dialog';
import { ActionDialog } from '@/components/app/action-dialog';
import { BulkBar, SelectAll, SelectRow, useBulkAction, useSelection } from '@/components/app/bulk';
import { ExportMenu, ImportButton, PagerFull, SortHead } from '@/components/app/data-table';
import { Field } from '@/components/app/form-field';
import { FilterButtons, SearchForm } from '@/components/app/list-controls';
import { Page, PageHeader, Panel } from '@/components/app/page';
import { Async, Empty } from '@/components/app/states';
import { Stamp } from '@/components/app/status';
import { useAction } from '@/components/app/use-action';
import { useListState } from '@/components/app/use-list-state';
import type { Klasifikasi } from '@/domain/reference';
import { api, qs } from '@/lib/api-client';

type View = 'aktif' | 'nonaktif' | 'semua';
const KEYS = ['klasifikasi', 'klasifikasi-options'];

/**
 * Kode klasifikasi arsip dari Keputusan Gubernur (mis. PK.00.00, HM.03.04). Dipakai pada nomor surat, sebagai
 * pilihan saat mencatat surat masuk dan keluar, dan untuk menyaring arsip. Isi lewat impor Excel dari lampiran Kepgub.
 */
export function KlasifikasiPage() {
  const ls = useListState<View>('aktif', { sort: 'kode', dir: 'asc' });
  const { view, q, page, size, sort, dir, set } = ls;
  const params = { q, page, pageSize: size, sort, dir, aktif: view === 'aktif' ? '1' : view === 'nonaktif' ? '0' : '' };
  const list = useQuery({ queryKey: ['klasifikasi', params], queryFn: () => api.get<{ items: Klasifikasi[]; total: number; page: number; pageSize: number }>(`/klasifikasi${qs(params)}`), placeholderData: (p) => p });
  const rows = list.data?.items || [];
  const sel = useSelection(rows.map((r) => r.id), `${view}|${q}|${page}`);
  const bulk = useBulkAction(KEYS, (id) => rows.find((r) => r.id === id)?.kode || `Kode ${id}`);
  const [edit, setEdit] = useState<Klasifikasi | 'baru' | null>(null);
  const [confirm, setConfirm] = useState<boolean | null>(null);
  const [del, setDel] = useState<Klasifikasi | 'banyak' | null>(null);
  return (
    <Page wide>
      <PageHeader title="Klasifikasi Arsip" intro="Kode klasifikasi sesuai Keputusan Gubernur. Dipakai pada nomor surat (mis. 0779/PK.00.00) dan untuk menyaring arsip.">
        <ImportButton path="/klasifikasi/impor" title="Impor klasifikasi dari Excel" desc="Kolom: Kode, Nama, Keterangan. Kode yang sudah ada diperbarui namanya." keys={KEYS} />
        <ExportMenu path="/klasifikasi" params={params} />
        <Button onClick={() => setEdit('baru')}><PlusIcon aria-hidden /> Tambah Kode</Button>
      </PageHeader>
      <Panel>
        <div className="flex flex-col gap-3 border-b border-line p-4 lg:flex-row lg:items-center lg:justify-between">
          <FilterButtons label="Tampilkan" value={view} onChange={(v) => set({ tampil: v })} options={[{ value: 'aktif', label: 'Aktif' }, { value: 'nonaktif', label: 'Tidak dipakai' }, { value: 'semua', label: 'Semua' }]} />
          <SearchForm value={q} onSearch={(v) => set({ q: v })} label="Cari klasifikasi" placeholder="Kode atau nama" className="sm:w-80" />
        </div>
        <Async q={list} isEmpty={(d) => d.items.length === 0} empty={<div className="p-4"><Empty title={q ? 'Tidak ada kode yang cocok' : 'Belum ada kode klasifikasi'} text="Impor daftar kode dari lampiran Kepgub (Excel), atau tambahkan satu per satu." /></div>}>
          {(d) => (
            <>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-12 pl-5"><SelectAll sel={sel} /></TableHead>
                    <SortHead col="kode" ls={ls}>Kode</SortHead>
                    <SortHead col="nama" ls={ls}>Nama</SortHead>
                    <SortHead col="surat" ls={ls} className="hidden sm:table-cell">Surat</SortHead>
                    <TableHead className="text-right"><span className="sr-only">Tindakan</span></TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {d.items.map((x) => (
                    <TableRow key={x.id} data-state={sel.has(x.id) ? 'selected' : undefined}>
                      <TableCell className="pl-5"><SelectRow sel={sel} id={x.id} label={x.kode} /></TableCell>
                      <TableCell className="whitespace-nowrap"><Stamp>{x.kode}</Stamp></TableCell>
                      <TableCell className="max-w-xl">
                        <span className="flex flex-wrap items-center gap-2 font-semibold">{x.nama}{!x.aktif && <Badge tone="late">Tidak dipakai</Badge>}</span>
                        {x.keterangan && <span className="block text-muted-foreground">{x.keterangan}</span>}
                      </TableCell>
                      <TableCell className="hidden tabular-nums sm:table-cell">{x.jumlah_surat}</TableCell>
                      <TableCell className="text-right"><span className="inline-flex gap-2">
                        <Button size="sm" variant="outline" onClick={() => setEdit(x)} aria-label={`Ubah ${x.kode}`}>Ubah</Button>
                        <Button size="sm" variant="destructive" onClick={() => setDel(x)} aria-label={`Hapus ${x.kode}`}>Hapus</Button>
                      </span></TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <div className="border-t border-line p-4"><PagerFull page={d.page} pageSize={d.pageSize} total={d.total} onPage={(p) => set({ halaman: p })} onSize={(n) => set({ baris: n })} /></div>
            </>
          )}
        </Async>
      </Panel>
      <BulkBar sel={sel}>
        <Button size="sm" variant="outline" onClick={() => setConfirm(true)}>Aktifkan</Button>
        <Button size="sm" variant="outline" onClick={() => setConfirm(false)}>Tandai tidak dipakai</Button>
        <Button size="sm" variant="destructive" onClick={() => setDel('banyak')}>Hapus</Button>
      </BulkBar>
      {bulk.dialog}
      {del && del !== 'banyak' && (
        <DeleteDialog open onOpenChange={(o) => !o && setDel(null)} title={`Hapus kode klasifikasi ${del.kode}?`} path={`/klasifikasi/${del.id}`} keys={KEYS} success="Kode klasifikasi sudah dihapus."
          description="Hanya dapat dihapus bila belum dipakai. Yang sudah dipakai cukup ditandai tidak dipakai agar data lama tetap utuh." />
      )}
      {del === 'banyak' && (
        <ActionDialog open onOpenChange={(o) => !o && setDel(null)} danger title={`Hapus ${sel.count} kode klasifikasi?`} confirmLabel="Hapus" pending={bulk.pending}
          description="Hanya yang belum dipakai yang terhapus. Sisanya dilaporkan beserta alasannya."
          onConfirm={async () => { if (await bulk.run('/klasifikasi/bulk/hapus', {}, 'dihapus', sel)) setDel(null); }} />
      )}
      {confirm !== null && (
        <ActionDialog open onOpenChange={(o) => !o && setConfirm(null)} title={`${confirm ? 'Aktifkan' : 'Tandai tidak dipakai'} ${sel.count} kode?`} confirmLabel={confirm ? 'Aktifkan' : 'Tandai tidak dipakai'} pending={bulk.pending}
          description={confirm ? 'Kode kembali muncul sebagai pilihan.' : 'Kode tidak muncul lagi sebagai pilihan. Surat lama tidak berubah.'}
          onConfirm={async () => { if (await bulk.run('/klasifikasi/bulk/aktif', { aktif: confirm }, confirm ? 'diaktifkan' : 'diperbarui', sel)) setConfirm(null); }} />
      )}
      {edit && <KlasifikasiDialog item={edit === 'baru' ? null : edit} onClose={() => setEdit(null)} />}
    </Page>
  );
}

function KlasifikasiDialog({ item, onClose }: { item: Klasifikasi | null; onClose: () => void }) {
  const [v, setV] = useState({ kode: item?.kode || '', nama: item?.nama || '', keterangan: item?.keterangan || '', aktif: item?.aktif ?? true });
  const [err, setErr] = useState('');
  const save = useAction(() => (item ? api.put(`/klasifikasi/${item.id}`, v) : api.post('/klasifikasi', v)), { success: item ? 'Kode klasifikasi disimpan.' : 'Kode klasifikasi ditambahkan.', keys: KEYS, onDone: onClose });
  const put = (k: 'kode' | 'nama' | 'keterangan') => (e: { target: { value: string } }) => setV((s) => ({ ...s, [k]: e.target.value }));
  return (
    <ActionDialog open onOpenChange={(o) => !o && onClose()} title={item ? `Ubah ${item.kode}` : 'Tambah kode klasifikasi'} error={err || save.error?.message} confirmLabel={item ? 'Simpan perubahan' : 'Tambah kode'} pending={save.isPending}
      onConfirm={() => { if (!v.kode.trim() || !v.nama.trim()) return setErr('Kode dan nama wajib diisi.'); setErr(''); save.mutate(); }}>
      <div className="flex flex-col gap-4">
        <Field label="Kode" required hint="Seperti tertulis di Kepgub, mis. PK.00.00.">{(p) => <Input {...p} value={v.kode} onChange={(e) => setV((s) => ({ ...s, kode: e.target.value.toUpperCase() }))} autoCapitalize="characters" spellCheck={false} className="font-mono" />}</Field>
        <Field label="Nama" required>{(p) => <Input {...p} value={v.nama} onChange={put('nama')} />}</Field>
        <Field label="Keterangan">{(p) => <Textarea {...p} rows={2} value={v.keterangan} onChange={put('keterangan')} />}</Field>
        {item && <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm"><Checkbox checked={v.aktif} onCheckedChange={(c) => setV((s) => ({ ...s, aktif: c === true }))} /> Masih dipakai (muncul sebagai pilihan)</label>}
      </div>
    </ActionDialog>
  );
}

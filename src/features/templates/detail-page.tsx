'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { DeleteDialog } from '@/components/app/delete-dialog';
import { useQuery } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { Input, NativeSelect, Textarea } from '@/components/ui/input';
import { Combobox } from '@/components/ui/combobox';
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { ActionDialog } from '@/components/app/action-dialog';
import { FilePicker } from '@/components/app/file-picker';
import { Field } from '@/components/app/form-field';
import { Page, PageHeader, Section } from '@/components/app/page';
import { Async, Loading, ErrorState } from '@/components/app/states';
import { DocPreview } from '@/components/app/doc-preview';
import { Stamp } from '@/components/app/status';
import { useAction } from '@/components/app/use-action';
import type { TemplateField } from '@/domain/letter-out';
import { useTemplate, type TemplateDetail } from './api';
import { useRefValues } from '@/features/reference/api';
import { REF_KATEGORI } from '@/domain/reference';
import { api } from '@/lib/api-client';
import { fmtDateTime } from '@/lib/format';

type Version = TemplateDetail['versions'][number];
type Open = { kind: 'edit' } | { kind: 'delete' } | { kind: 'upload' } | { kind: 'fields'; v: Version } | { kind: 'preview'; v: Version } | { kind: 'activate'; v: Version } | null;

const TYPE_LABEL: Record<Exclude<TemplateField['type'], 'table'>, string> = { text: 'Satu baris', textarea: 'Beberapa baris', rich: 'Teks kaya (tabel, daftar)', date: 'Tanggal' };

export function TemplateDetailPage({ id }: { id: string }) {
  const q = useTemplate(id);
  const router = useRouter();
  const [open, setOpen] = useState<Open>(null);
  const close = () => setOpen(null);
  return (
    <Page>
      <Async q={q} isEmpty={() => false}>
        {({ template: t, versions }) => (
          <>
            <PageHeader title={t.nama} back={{ href: '/buat-surat/template', label: 'Kelola Template' }}
              intro={`${t.jenis}. ${t.aktif ? 'Dapat dipilih di halaman Buat Surat.' : 'Tidak dipakai: tidak muncul di halaman Buat Surat.'}`}>
              <Button onClick={() => setOpen({ kind: 'upload' })}>Unggah Versi Baru</Button>
              <Button variant="outline" onClick={() => setOpen({ kind: 'edit' })}>Ubah Keterangan</Button>
              <Button variant="destructive" onClick={() => setOpen({ kind: 'delete' })}>Hapus Template</Button>
            </PageHeader>
            <Section title="Versi template" intro="Hanya satu versi yang dipakai untuk surat baru. Versi lama tetap tersimpan dan dapat dipakai lagi.">
              <ol className="flex flex-col gap-3">
                {versions.map((v) => (
                  <li key={v.id}><Card className={v.aktif ? 'border-primary' : ''}><CardContent className="flex flex-col gap-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold">Versi {v.versi}</span>
                      {v.aktif && <Badge tone="ok">Sedang dipakai</Badge>}
                    </div>
                    {v.catatan && <p>{v.catatan}</p>}
                    <p className="text-muted-foreground">Diunggah {fmtDateTime(v.created_at)}{v.dibuat_oleh ? ` oleh ${v.dibuat_oleh}` : ''}. {v.fields.length} isian.</p>
                    <div className="flex flex-wrap gap-3">
                      <Button variant="outline" onClick={() => setOpen({ kind: 'preview', v })}>Lihat Contoh</Button>
                      <Button variant="outline" onClick={() => setOpen({ kind: 'fields', v })}>Atur Isian</Button>
                      <Button asChild variant="outline" className="no-underline"><a href={`/api/templates/${t.id}/versi/${v.id}/unduh`}>Unduh File DOCX</a></Button>
                      {!v.aktif && <Button onClick={() => setOpen({ kind: 'activate', v })}>Pakai Versi Ini</Button>}
                    </div>
                  </CardContent></Card></li>
                ))}
              </ol>
            </Section>
            {open?.kind === 'edit' && <EditDialog t={t} onClose={close} />}
            {open?.kind === 'delete' && <DeleteDialog open onOpenChange={(o) => !o && close()} title={`Hapus template ${t.nama}?`} path={`/templates/${t.id}`} keys={['template', 'templates']} success="Template sudah dihapus."
              description="Template beserta semua versinya dihapus. Bila sudah ada surat yang dibuat darinya, cukup nonaktifkan lewat Ubah Keterangan." onDone={() => router.push('/buat-surat/template')} />}
            {open?.kind === 'upload' && <UploadDialog id={t.id} onClose={close} />}
            {open?.kind === 'fields' && <FieldsDialog id={t.id} v={open.v} onClose={close} />}
            {open?.kind === 'preview' && <PreviewDialog id={t.id} v={open.v} onClose={close} />}
            {open?.kind === 'activate' && <ActivateDialog id={t.id} v={open.v} onClose={close} />}
          </>
        )}
      </Async>
    </Page>
  );
}

const KEYS = ['template', 'templates'];

function EditDialog({ t, onClose }: { t: TemplateDetail['template']; onClose: () => void }) {
  const jenisList = useRefValues('jenis_surat', REF_KATEGORI.jenis_surat.defaults);
  const [v, setV] = useState({ nama: t.nama, jenis: t.jenis, deskripsi: t.deskripsi || '', kode_klasifikasi: t.kode_klasifikasi || '', aktif: t.aktif });
  const save = useAction(() => api.put(`/templates/${t.id}`, v), { success: 'Keterangan template sudah disimpan.', keys: KEYS, onDone: onClose });
  const put = (k: 'nama' | 'jenis' | 'deskripsi' | 'kode_klasifikasi') => (e: { target: { value: string } }) => setV((s) => ({ ...s, [k]: e.target.value }));
  return (
    <ActionDialog open onOpenChange={(o) => !o && onClose()} title="Ubah keterangan template" error={save.error?.message} confirmLabel="Simpan Perubahan" pending={save.isPending} onConfirm={() => save.mutate()}>
      <div className="flex flex-col gap-5">
        <Field label="Nama template" required>{(p) => <Input {...p} value={v.nama} onChange={put('nama')} />}</Field>
        <Field label="Jenis surat" required hint="Pilih dari daftar jenis surat di Data Referensi, atau ketik yang lain.">{(p) => <Combobox {...p} allowCustom value={v.jenis} onChange={(x) => put('jenis')({ target: { value: x } })} options={jenisList.map((x) => ({ value: x }))} placeholder="Pilih atau tulis jenis surat" searchPlaceholder="Cari jenis surat…" />}</Field>
        <Field label="Kode klasifikasi">{(p) => <Input {...p} value={v.kode_klasifikasi} onChange={put('kode_klasifikasi')} />}</Field>
        <Field label="Keterangan">{(p) => <Textarea {...p} value={v.deskripsi} onChange={put('deskripsi')} />}</Field>
        <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-md border border-border px-3 text-sm">
          <Checkbox checked={v.aktif} onCheckedChange={(c) => setV((s) => ({ ...s, aktif: c === true }))} /> Dapat dipilih di halaman Buat Surat
        </label>
      </div>
    </ActionDialog>
  );
}

function UploadDialog({ id, onClose }: { id: number; onClose: () => void }) {
  const [files, setFiles] = useState<File[]>([]);
  const [catatan, setCatatan] = useState('');
  const [aktifkan, setAktifkan] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const save = useAction(() => api.upload(`/templates/${id}/versi`, { catatan, aktifkan: String(aktifkan) }, { file: files[0] }), {
    success: 'Versi baru sudah diunggah.', keys: KEYS, onDone: onClose,
  });
  return (
    <ActionDialog open onOpenChange={(o) => !o && onClose()} title="Unggah versi baru" error={err || save.error?.message} confirmLabel="Unggah Versi" pending={save.isPending}
      description="Isian dibaca otomatis dari tulisan {{nama_isian}} di dalam dokumen."
      onConfirm={() => { if (!files[0]) return setErr('Pilih file DOCX terlebih dahulu.'); setErr(null); save.mutate(); }}>
      <div className="flex flex-col gap-5">
        <FilePicker files={files} onChange={setFiles} multiple={false} accept=".docx" label="Pilih File DOCX" />
        <Field label="Apa yang berubah?">{(p) => <Input {...p} value={catatan} onChange={(e) => setCatatan(e.target.value)} placeholder="Contoh: alamat kantor diperbarui" />}</Field>
        <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-md border border-border px-3 text-sm">
          <Checkbox checked={aktifkan} onCheckedChange={(c) => setAktifkan(c === true)} /> Langsung pakai versi ini untuk surat baru
        </label>
      </div>
    </ActionDialog>
  );
}

function FieldsDialog({ id, v, onClose }: { id: number; v: Version; onClose: () => void }) {
  const [fields, setFields] = useState(v.fields);
  const save = useAction(() => api.put(`/templates/${id}/versi/${v.id}/field`, { fields }), { success: 'Pengaturan isian sudah disimpan.', keys: KEYS, onDone: onClose });
  const set = (name: string, patch: Partial<TemplateField>) => setFields((fs) => fs.map((f) => (f.name === name ? { ...f, ...patch } : f)));
  return (
    <ActionDialog open onOpenChange={(o) => !o && onClose()} title={`Atur isian versi ${v.versi}`} error={save.error?.message} confirmLabel="Simpan Isian" pending={save.isPending}
      description="Ubah judul isian yang dilihat pegawai saat mengisi surat. Isian yang diisi otomatis (nomor, tanggal, tujuan, penanda tangan, dan sejenisnya) tidak perlu diatur." onConfirm={() => save.mutate()}>
      <ol className="flex flex-col gap-4">
        {fields.map((f) => (
          <li key={f.name} className="flex flex-col gap-3 rounded-md border border-border p-4">
            <p className="flex flex-wrap items-center gap-2">
              {f.type === 'table' ? <><Badge tone="accent">Tabel berulang</Badge>{(f.columns || []).map((c) => <Stamp key={c.name}>{`{{${c.name}}}`}</Stamp>)}</> : <Stamp>{`{{${f.name}}}`}</Stamp>}
              {(f.sistem || f.bawaan) && <Badge>Diisi otomatis</Badge>}
            </p>
            {f.sistem || f.bawaan ? <p className="text-muted-foreground">{f.bawaan ? 'Diisi dari kolom bawaan formulir Buat Surat (nomor, tanggal, tujuan, perihal, sifat, lampiran, klasifikasi).' : f.label}</p> : f.type === 'table' ? (
              <>
                <Field label="Judul tabel" required>{(p) => <Input {...p} value={f.label} onChange={(e) => set(f.name, { label: e.target.value })} />}</Field>
                <p className="text-sm text-muted-foreground">Baris tabel ini diulang sebanyak data yang diisi pegawai. Kolom nomor diisi 1, 2, 3 bila dikosongkan.</p>
                <div className="grid gap-3 sm:grid-cols-2">
                  {(f.columns || []).map((c) => (
                    <Field key={c.name} label={`Judul kolom {{${c.name}}}`}>{(p) => <Input {...p} value={c.label} onChange={(e) => set(f.name, { columns: (f.columns || []).map((x) => (x.name === c.name ? { ...x, label: e.target.value } : x)) })} />}</Field>
                  ))}
                </div>
                <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm"><Checkbox checked={f.required} onCheckedChange={(c) => set(f.name, { required: c === true })} /> Wajib diisi</label>
              </>
            ) : (
              <>
                <Field label="Judul isian" required>{(p) => <Input {...p} value={f.label} onChange={(e) => set(f.name, { label: e.target.value })} />}</Field>
                <Field label="Bentuk isian" required>
                  {(p) => <NativeSelect {...p} value={f.type} onChange={(e) => set(f.name, { type: e.target.value as TemplateField['type'] })}>{Object.entries(TYPE_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</NativeSelect>}
                </Field>
                <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm"><Checkbox checked={f.required} onCheckedChange={(c) => set(f.name, { required: c === true })} /> Wajib diisi</label>
              </>
            )}
          </li>
        ))}
      </ol>
    </ActionDialog>
  );
}

function PreviewDialog({ id, v, onClose }: { id: number; v: Version; onClose: () => void }) {
  const q = useQuery({ queryKey: ['template-preview', id, v.id], queryFn: () => api.get<{ html?: string; halaman?: string[] }>(`/templates/${id}/versi/${v.id}/pratinjau`) });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle>Contoh versi {v.versi}</DialogTitle>
          <DialogDescription>Tulisan dalam kurung siku, misalnya [perihal], akan diganti dengan isian surat.</DialogDescription>
        </DialogHeader>
        <DialogBody>
          {q.isPending ? <Loading label="Sedang menyiapkan contoh…" /> : q.isError ? <ErrorState error={q.error} retry={() => q.refetch()} />
            : <div className="rounded-xl border border-border bg-muted p-3 sm:p-5"><DocPreview halaman={q.data.halaman} html={q.data.html} /></div>}
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}

function ActivateDialog({ id, v, onClose }: { id: number; v: Version; onClose: () => void }) {
  const save = useAction(() => api.post(`/templates/${id}/versi/${v.id}/aktifkan`), { success: `Versi ${v.versi} sekarang dipakai untuk surat baru.`, keys: KEYS, onDone: onClose });
  return (
    <ActionDialog open onOpenChange={(o) => !o && onClose()} title={`Pakai versi ${v.versi}?`} error={save.error?.message} confirmLabel={`Pakai Versi ${v.versi}`} pending={save.isPending}
      description="Surat keluar yang dibuat mulai sekarang memakai versi ini. Surat yang sudah ada tidak berubah." onConfirm={() => save.mutate()} />
  );
}

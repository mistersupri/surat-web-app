'use client';
import { useDeferredValue, useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { DownloadIcon, PaperclipIcon, RefreshCwIcon } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input, NativeSelect, Textarea } from '@/components/ui/input';
import { Combobox } from '@/components/ui/combobox';
import { Field } from '@/components/app/form-field';
import { ErrorState, Loading } from '@/components/app/states';
import { RichEditor } from '@/components/app/rich-editor';
import { SIFAT } from '@/domain/letter-in';
import { isAutoField, signerFieldKind, tableRows, type TemplateField } from '@/domain/letter-out';
import { richIsEmpty } from '@/domain/rich-text';
import { useRefValues } from '@/features/reference/api';
import { InstansiUnitFields, KlasifikasiField } from '@/features/reference/pickers';
import { api, downloadPost } from '@/lib/api-client';
import type { UserOption } from '@/features/letters-in/api';
import { DocPreview } from '@/components/app/doc-preview';
import { TableField } from './table-field';

export interface LetterValues {
  perihal: string; tujuan: string; instansi: string; unit_kerja: string; tempat: string;
  tgl_surat: string; nomor_urut: string; kode_klasifikasi: string; sifat: string; lampiran: string;
  penandatangan_id: number | null; fields: Record<string, string>;
  lampiran_judul: string; lampiran_isi: string;
}

/** Tunda nilai sampai pengguna berhenti mengetik sebentar, agar pratinjau tidak dibuat ulang di setiap ketukan. */
function useDebounced<T>(value: T, ms: number) {
  const [v, setV] = useState(value);
  useEffect(() => { const t = setTimeout(() => setV(value), ms); return () => clearTimeout(t); }, [value, ms]);
  return v;
}

/** Nilai isian pejabat (nama, NIP, jabatan, pangkat) dari akun penanda tangan. Hanya isian yang belum diketik sendiri dan yang datanya ada di akun. */
function signerFill(fields: TemplateField[], signer: UserOption | undefined, current: Record<string, string>, touched: Set<string> = new Set(), overwrite = false) {
  const out: Record<string, string> = {};
  if (!signer) return out;
  const data = { nama: signer.nama, nip: signer.nip, jabatan: signer.jabatan, pangkat: signer.pangkat };
  for (const x of fields) {
    const kind = signerFieldKind(x);
    const v = kind ? data[kind] : null;
    if (kind && v && !touched.has(x.name) && (overwrite || !current[x.name])) out[x.name] = v;
  }
  return out;
}

/** Petunjuk di bawah isian pejabat: dari mana nilainya, atau ajakan melengkapi data akunnya. */
function signerHint(x: TemplateField, signer: UserOption | undefined) {
  const kind = signerFieldKind(x);
  if (!kind) return undefined;
  if (!signer) return 'Pilih penanda tangan di bawah agar terisi dari data akunnya, atau isi sendiri.';
  const v = { nama: signer.nama, nip: signer.nip, jabatan: signer.jabatan, pangkat: signer.pangkat }[kind];
  return v ? `Diambil dari data akun ${signer.nama}. Boleh diubah.` : `Data ini belum ada di akun ${signer.nama}. Isi sendiri, atau lengkapi di menu Pengguna.`;
}

function Block({ title, intro, children }: { title: string; intro?: string; children: React.ReactNode }) {
  return (
    <Card><CardContent className="grid gap-4 sm:grid-cols-2">
      <div className="flex flex-col gap-0.5 sm:col-span-2">
        <h3 className="text-base font-bold">{title}</h3>
        {intro && <p className="text-sm text-muted-foreground">{intro}</p>}
      </div>
      {children}
    </CardContent></Card>
  );
}

/**
 * Formulir surat dari template DOCX, dengan pratinjau berdampingan yang diperbarui otomatis saat mengetik.
 * Kolom bawaan (nomor, klasifikasi, tanggal, tujuan, perihal, sifat, lampiran, penanda tangan) mengisi placeholder
 * template secara otomatis, juga nama lain yang lazim seperti {{tujuan_surat}} atau {{nomor_klasifikasi}}.
 * Tabel berulang di template (mis. daftar siswa) diisi per baris, dan halaman lampiran (mis. susunan panitia surat
 * tugas) dapat ditambahkan di akhir surat. Tidak ada yang disimpan: hasilnya diunduh, dicetak, dan ditandatangani.
 */
export function LetterForm({ fields, versionId, initial, signers, onSubmit, pending, submitLabel, cancel }: {
  fields: TemplateField[]; versionId: number; initial: LetterValues; signers: UserOption[];
  onSubmit: (v: LetterValues, nomor: string | null) => void; pending: boolean; submitLabel: string; cancel?: React.ReactNode;
}) {
  const [f, setF] = useState(() => ({ ...initial, fields: { ...initial.fields, ...signerFill(fields, signers.find((u) => u.id === initial.penandatangan_id), initial.fields) } }));
  // Isian pejabat yang sudah diketik sendiri tidak ditimpa saat penanda tangan diganti.
  const [touched, setTouched] = useState<Set<string>>(() => new Set());
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [dl, setDl] = useState<'' | 'docx' | 'pdf'>('');
  const [withLampiran, setWithLampiran] = useState(!richIsEmpty(initial.lampiran_isi));
  const sifatList = useRefValues('sifat', SIFAT);
  const own = fields.filter((x) => !isAutoField(x));
  const uses = (...names: string[]) => fields.some((x) => names.includes(x.name));
  const body = { template_version_id: versionId, ...f, lampiran_isi: withLampiran ? f.lampiran_isi : '' };
  const debounced = useDebounced(JSON.stringify(body), 700);
  const preview = useQuery({
    queryKey: ['draft-preview', debounced],
    queryFn: () => api.post<{ html?: string; halaman?: string[]; nomor: string }>('/buat-surat/pratinjau', JSON.parse(debounced)),
    placeholderData: (p) => p,
  });
  const doc = useDeferredValue(preview.data);
  const put = (patch: Partial<LetterValues>) => setF((cur) => ({ ...cur, ...patch }));
  const setField = (name: string, v: string, manual = true) => {
    if (manual) setTouched((t) => new Set(t).add(name));
    setF((cur) => ({ ...cur, fields: { ...cur.fields, [name]: v } }));
  };
  const signer = signers.find((u) => u.id === f.penandatangan_id);
  const pickSigner = (id: number | null) => setF((cur) => ({ ...cur, penandatangan_id: id, fields: { ...cur.fields, ...signerFill(own, signers.find((u) => u.id === id), cur.fields, touched, true) } }));
  const validate = () => {
    const e: Record<string, string> = {};
    if (!f.perihal.trim()) e.perihal = 'Perihal wajib diisi.';
    if (!f.tujuan.trim()) e.tujuan = 'Tujuan surat wajib diisi.';
    if (!f.tgl_surat) e.tgl_surat = 'Tanggal surat wajib diisi.';
    for (const x of own) {
      const v = f.fields[x.name];
      const empty = x.type === 'table' ? !tableRows(v).some((r) => Object.values(r).some((c) => c.trim())) : richIsEmpty(v);
      if (x.required && empty) e[`f_${x.name}`] = `${x.label} wajib diisi.`;
    }
    setErrs(e);
    if (Object.keys(e).length) toast.error('Ada isian yang perlu dilengkapi. Lihat tulisan merah.');
    return Object.keys(e).length === 0;
  };
  const download = async (format: 'docx' | 'pdf') => {
    setDl(format);
    try { await downloadPost(`/buat-surat/pratinjau?format=${format}`, body); } catch (e) { toast.error((e as Error).message); } finally { setDl(''); }
  };
  const nomor = preview.data?.nomor;
  return (
    <form noValidate className="grid items-start gap-6 xl:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]"
      onSubmit={(e) => { e.preventDefault(); if (validate()) onSubmit({ ...f, lampiran_isi: withLampiran ? f.lampiran_isi : '' }, f.nomor_urut.trim() && nomor ? nomor : null); }}>
      <div className="flex min-w-0 flex-col gap-5">
        <Block title="Nomor dan tanggal" intro={nomor ? `Nomor di surat: ${nomor}` : 'Nomor disusun dari pola di Pengaturan > Nomor surat.'}>
          <KlasifikasiField value={f.kode_klasifikasi} onChange={(v) => put({ kode_klasifikasi: v })} />
          <Field label="Nomor urut" hint="Bila sudah ada, mis. 0779. Kosong: ditulis titik-titik untuk diisi setelah dicetak.">{(p) => <Input {...p} value={f.nomor_urut} onChange={(e) => put({ nomor_urut: e.target.value })} />}</Field>
          <Field label="Tanggal surat" required error={errs.tgl_surat}>{(p) => <Input {...p} type="date" value={f.tgl_surat} onChange={(e) => put({ tgl_surat: e.target.value })} />}</Field>
          <Field label="Sifat">{(p) => <NativeSelect {...p} value={f.sifat} onChange={(e) => put({ sifat: e.target.value })}><option value="">Tidak ditulis</option>{sifatList.map((x) => <option key={x}>{x}</option>)}</NativeSelect>}</Field>
          <Field className="sm:col-span-2" label="Lampiran" hint={withLampiran ? 'Halaman lampiran ditambahkan di bawah. Contoh: 1 (satu) berkas.' : 'Contoh: 1 berkas. Kosong: ditulis "-".'}>{(p) => <Input {...p} value={f.lampiran} onChange={(e) => put({ lampiran: e.target.value })} />}</Field>
        </Block>

        <Block title="Tujuan surat" intro="Unit kerja adalah bagian dari instansi. Di surat, jabatan, unit kerja, dan instansi ditulis berurutan.">
          <Field className="sm:col-span-2" label="Ditujukan kepada" required error={errs.tujuan} hint="Jabatan atau nama penerima, mis. Kepala Satuan Pendidikan.">{(p) => <Input {...p} value={f.tujuan} onChange={(e) => put({ tujuan: e.target.value })} />}</Field>
          <InstansiUnitFields instansiLabel="Instansi tujuan" unitLabel="Unit kerja tujuan" instansi={f.instansi} unit={f.unit_kerja}
            onInstansi={(v) => put({ instansi: v })} onUnit={(v) => put({ unit_kerja: v })} />
          {uses('tempat_tujuan', 'alamat_tujuan', 'di') && (
            <Field className="sm:col-span-2" label="Di (tempat tujuan)" hint="Kosong: kota kantor dari Pengaturan.">{(p) => <Input {...p} value={f.tempat} onChange={(e) => put({ tempat: e.target.value })} />}</Field>
          )}
        </Block>

        <Block title="Isi surat">
          <Field className="sm:col-span-2" label="Perihal" required error={errs.perihal}>{(p) => <Textarea {...p} rows={2} value={f.perihal} onChange={(e) => put({ perihal: e.target.value })} />}</Field>
          {own.map((x) => (
            <Field key={x.name} className={x.type === 'text' || x.type === 'date' ? '' : 'sm:col-span-2'} label={x.label} required={x.required} error={errs[`f_${x.name}`]}
              hint={x.type === 'rich' ? 'Bisa diberi tabel, daftar bernomor, dan huruf tebal. Tata letak mengikuti template.' : x.type === 'table' ? 'Baris tabel di surat mengikuti baris yang diisi di sini.' : signerHint(x, signer)}>
              {(p) => (x.type === 'table'
                ? <TableField id={p.id} columns={x.columns || []} value={f.fields[x.name] || ''} onChange={(v) => setField(x.name, v)} invalid={!!p['aria-invalid']} describedBy={p['aria-describedby']} />
                : x.type === 'rich'
                ? <RichEditor id={p.id} label={x.label} invalid={!!p['aria-invalid']} describedBy={p['aria-describedby']} value={f.fields[x.name] || ''} onChange={(h) => setField(x.name, h)} />
                : x.type === 'textarea'
                ? <Textarea {...p} rows={4} value={f.fields[x.name] || ''} onChange={(e) => setField(x.name, e.target.value)} />
                : <Input {...p} type={x.type === 'date' ? 'date' : 'text'} value={f.fields[x.name] || ''} onChange={(e) => setField(x.name, e.target.value)} />)}
            </Field>
          ))}
        </Block>

        <Block title="Penanda tangan">
          <Field className="sm:col-span-2" label="Ditandatangani oleh" required hint="Nama, jabatan, dan NIP diambil dari akun pengguna.">
            {(p) => (
              <Combobox {...p} value={f.penandatangan_id != null ? String(f.penandatangan_id) : ''} onChange={(x) => pickSigner(x ? Number(x) : null)} emptyLabel="Pilih penanda tangan" placeholder="Pilih penanda tangan"
                searchPlaceholder="Cari nama atau jabatan…" options={signers.map((u) => ({ value: String(u.id), label: u.nama, description: u.jabatan || undefined }))} />
            )}
          </Field>
        </Block>

        <Card><CardContent className="flex flex-col gap-4">
          <label className="flex min-h-11 cursor-pointer items-start gap-3">
            <Checkbox className="mt-0.5" checked={withLampiran} onCheckedChange={(c) => { setWithLampiran(c === true); if (c === true && !f.lampiran) put({ lampiran: '1 (satu) berkas' }); }} />
            <span className="flex flex-col gap-0.5">
              <span className="flex items-center gap-2 font-bold"><PaperclipIcon className="size-4" aria-hidden /> Tambahkan halaman lampiran</span>
              <span className="text-sm text-muted-foreground">Halaman baru di akhir surat, dengan rujukan nomor dan tanggal surat. Untuk daftar nama surat tugas, rincian anggaran, dan sejenisnya.</span>
            </span>
          </label>
          {withLampiran && (
            <>
              <Field label="Judul lampiran" hint="Contoh: Daftar Susunan Panitia.">{(p) => <Input {...p} value={f.lampiran_judul} onChange={(e) => put({ lampiran_judul: e.target.value })} />}</Field>
              <Field label="Isi lampiran" hint="Pakai tombol Tabel untuk membuat tabel. Teks dari Excel atau Word dapat ditempel langsung.">
                {(p) => <RichEditor id={p.id} label="Isi lampiran" describedBy={p['aria-describedby']} value={f.lampiran_isi} onChange={(h) => put({ lampiran_isi: h })} />}
              </Field>
            </>
          )}
        </CardContent></Card>

        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          {cancel}
          <Button type="submit" disabled={pending}>{pending ? 'Menyimpan…' : submitLabel}</Button>
        </div>
      </div>

      <section aria-label="Pratinjau surat" className="flex min-w-0 flex-col gap-3 xl:sticky xl:top-20">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
            <h2 className="text-base font-bold">Pratinjau</h2>
            <span className="flex items-center gap-1 text-xs text-muted-foreground" aria-live="polite">
              {preview.isFetching ? <><RefreshCwIcon className="size-3 animate-spin" aria-hidden /> Memperbarui…</> : 'Diperbarui otomatis saat Anda mengetik'}
            </span>
          </div>
          <div className="flex gap-2">
            <Button type="button" size="sm" variant="outline" disabled={dl !== ''} onClick={() => download('docx')}><DownloadIcon aria-hidden /> {dl === 'docx' ? 'Menyiapkan…' : 'Word'}</Button>
            <Button type="button" size="sm" variant="outline" disabled={dl !== ''} onClick={() => download('pdf')}><DownloadIcon aria-hidden /> {dl === 'pdf' ? 'Menyiapkan…' : 'PDF'}</Button>
          </div>
        </div>
        <div className="max-h-[calc(100dvh-10rem)] overflow-auto rounded-2xl border border-border bg-muted p-2 sm:p-5">
          {preview.isError && !doc ? <ErrorState error={preview.error} retry={() => preview.refetch()} /> : !doc ? <div className="rounded-xl bg-card p-6"><Loading label="Menyusun pratinjau…" rows={6} /></div> : (
            <DocPreview halaman={doc.halaman} html={doc.html} />
          )}
        </div>
      </section>
    </form>
  );
}

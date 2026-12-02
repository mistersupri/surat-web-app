'use client';
import { useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ScanTextIcon } from 'lucide-react';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input, NativeSelect, Textarea } from '@/components/ui/input';
import { OcrProgress, useOcrProgress } from '@/components/app/ocr-progress';
import { Combobox } from '@/components/ui/combobox';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { ChoiceRow, Choices, Field } from '@/components/app/form-field';
import { FilePicker } from '@/components/app/file-picker';
import { SIFAT } from '@/domain/letter-in';
import { REF_KATEGORI } from '@/domain/reference';
import { useRefValues } from '@/features/reference/api';
import { InstansiUnitFields, KlasifikasiField } from '@/features/reference/pickers';
import { useUserOptions, type UserOption } from '@/features/letters-in/api';
import { api } from '@/lib/api-client';

export type NomorMode = 'manual' | 'otomatis' | 'nanti' | 'tetap';
export interface RecordValues {
  nomor_mode: NomorMode; nomor_surat: string; kode_klasifikasi: string; tgl_surat: string; jenis: string; sifat: string;
  perihal: string; tujuan: string; instansi: string; unit_kerja: string; lampiran: string; penandatangan_id: string; catatan: string;
  /** Hanya TU atau admin saat mencatat surat lama: file yang diunggah adalah surat bertanda tangan, jadi langsung selesai. */
  sudah_ttd?: boolean;
}

interface Ocr { fields: Record<string, { value: string; conf: number; review?: boolean }>; quality: { meanConf: number; warnings: string[]; engine?: string }; preview?: string; pages?: number }

const withCurrent = (list: string[], v: string) => (v && !list.includes(v) ? [v, ...list] : list);
const norm = (s: string) => s.toLowerCase().replace(/[^a-z]/g, '');
/** Penanda tangan dari nama yang terbaca: nama pengguna yang sama, atau yang memuat nama itu. */
const matchSigner = (signers: UserOption[], nama: string) => {
  const n = norm(nama);
  if (n.length < 4) return undefined;
  return signers.find((u) => norm(u.nama) === n) || signers.find((u) => norm(u.nama).includes(n) || n.includes(norm(u.nama)));
};

/** Penanda isian hasil baca yang kurang yakin: kotak kuning. */
function OcrNote({ ocr, k, optional }: { ocr: Ocr | null; k: string; optional?: boolean }) {
  if (!ocr) return null;
  const c = ocr.fields[k];
  if (c ? !c.review : optional) return null;
  return <p className="rounded-lg bg-warn-soft px-3 py-1 text-xs font-semibold text-warn">{c ? 'Kurang jelas terbaca. Periksa dengan suratnya.' : 'Tidak terbaca. Ketik sendiri.'}</p>;
}

/**
 * Formulir pencatatan surat keluar (seperti surat masuk): data dari surat yang sudah ditandatangani, bukan isinya.
 * `withFiles`: tampilkan pindaian surat bertanda tangan, yang juga dapat dibaca otomatis (OCR atau Gemini AI) untuk
 * mengisi nomor, tanggal, perihal, tujuan, jenis, sifat, lampiran, klasifikasi, dan penanda tangan.
 */
export function RecordForm({ initial, existingNomor, withFiles, allowSudahTtd, fileTitle, pending, submitLabel, onSubmit, cancel, extra }: {
  initial: RecordValues; existingNomor?: string | null; withFiles: boolean; allowSudahTtd?: boolean; fileTitle?: string; pending: boolean; submitLabel: string;
  onSubmit: (v: RecordValues, files: File[]) => void; cancel?: React.ReactNode; extra?: React.ReactNode;
}) {
  const [f, setF] = useState(initial);
  const [files, setFiles] = useState<File[]>([]);
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [ocr, setOcr] = useState<Ocr | null>(null);
  const [reading, setReading] = useState(false);
  const prog = useOcrProgress();
  const scanInput = useRef<HTMLInputElement>(null);
  const jenisList = useRefValues('jenis_surat', REF_KATEGORI.jenis_surat.defaults);
  const sifatList = useRefValues('sifat', SIFAT);
  const users = useUserOptions();
  const signers = useMemo(() => (users.data || []).filter((u) => ['pimpinan', 'pejabat', 'superadmin'].includes(u.role)), [users.data]);
  const settings = useQuery({ queryKey: ['settings'], queryFn: () => api.get<{ penomoran?: { format: string; kode_default: string } }>('/settings'), staleTime: 300_000 });
  const pola = settings.data?.penomoran;
  const set = (k: keyof RecordValues) => (e: { target: { value: string } }) => setF((s) => ({ ...s, [k]: e.target.value }));

  const readScan = async (file?: File) => {
    if (!file) return;
    const pdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
    if (!pdf && !/^image\/(jpeg|png|webp)$/.test(file.type)) { toast.error('Gunakan PDF, atau foto JPG, PNG, WebP.'); return; }
    setFiles((cur) => (cur.some((x) => x.name === file.name && x.size === file.size) ? cur : [file, ...cur]));
    setReading(true); prog.start();
    try {
      const r = await api.upload<Ocr>('/ocr/surat-keluar', {}, { foto: file }, prog.onUpload);
      prog.finish();
      setOcr(r);
      const g = (k: string) => r.fields[k]?.value || '';
      const signer = g('penandatangan') ? matchSigner(signers, g('penandatangan')) : undefined;
      setF((s) => ({
        ...s,
        ...(g('nomor_surat') && s.nomor_mode !== 'tetap' ? { nomor_mode: 'manual' as NomorMode, nomor_surat: g('nomor_surat') } : {}),
        kode_klasifikasi: g('kode_klasifikasi') || s.kode_klasifikasi,
        tgl_surat: g('tgl_surat') || s.tgl_surat,
        perihal: g('perihal') || s.perihal,
        tujuan: g('tujuan') || s.tujuan,
        instansi: g('instansi') || s.instansi,
        unit_kerja: g('unit_kerja') || s.unit_kerja,
        jenis: g('jenis') || s.jenis,
        sifat: g('sifat') || s.sifat,
        lampiran: r.fields.lampiran ? g('lampiran') : s.lampiran,
        penandatangan_id: signer ? String(signer.id) : s.penandatangan_id,
      }));
      toast.success('Isian diambil dari pindaian. Periksa sebelum menyimpan.');
    } catch (e) {
      prog.reset();
      toast.error((e as Error).message);
    } finally {
      setReading(false);
      if (scanInput.current) scanInput.current.value = '';
    }
  };

  const validate = () => {
    const e: Record<string, string> = {};
    if (!f.perihal.trim()) e.perihal = 'Perihal wajib diisi.';
    if (!f.tujuan.trim()) e.tujuan = 'Tujuan surat wajib diisi.';
    if (!f.tgl_surat) e.tgl_surat = 'Tanggal surat wajib diisi.';
    if (f.nomor_mode === 'manual' && !f.nomor_surat.trim()) e.nomor_surat = 'Tulis nomor surat seperti yang tertera di surat.';
    if (f.sudah_ttd && f.nomor_mode === 'nanti') e.nomor_surat = 'Surat yang sudah ditandatangani harus bernomor.';
    if (f.sudah_ttd && !files.length) e.sudah_ttd = 'Unggah pindaian surat yang sudah ditandatangani.';
    setErrs(e);
    if (Object.keys(e).length) toast.error('Ada isian yang perlu dilengkapi. Lihat tulisan merah.');
    return Object.keys(e).length === 0;
  };
  const modes: { value: NomorMode; label: string; hint: string }[] = [
    ...(existingNomor ? [{ value: 'tetap' as NomorMode, label: `Tetap ${existingNomor}`, hint: 'Nomor tidak diubah.' }] : []),
    { value: 'manual', label: 'Sudah ada nomor', hint: 'Ketik nomor yang tertulis di surat.' },
    { value: 'otomatis', label: 'Ambil nomor urut berikutnya', hint: pola ? `Pola: ${pola.format}` : 'Sesuai pola di Pengaturan > Nomor surat.' },
    ...(existingNomor ? [] : [{ value: 'nanti' as NomorMode, label: 'Nanti', hint: 'Surat belum dapat dikirim sebelum bernomor.' }]),
  ];
  const signerName = ocr?.fields.penandatangan?.value;
  return (
    <form noValidate className="flex flex-col gap-6" onSubmit={(e) => { e.preventDefault(); if (validate()) onSubmit(f, files); }}>
      {withFiles && (
        <Card><CardContent className="flex flex-col gap-3">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="flex min-w-0 flex-col gap-1">
              <h2 className="text-base font-bold">{fileTitle || (f.sudah_ttd ? 'Pindaian surat yang sudah ditandatangani' : 'Draf surat')}</h2>
              <p className="text-sm text-muted-foreground">Pilih berkas suratnya (PDF atau foto), lalu sistem mengisi formulir dari halaman pertama: nomor, tanggal, perihal, tujuan, jenis, sifat, lampiran, dan penanda tangan.</p>
            </div>
            {ocr && <Badge tone={ocr.quality.engine === 'gemini' ? 'yellow' : 'neutral'} className="shrink-0">{ocr.quality.engine === 'gemini' ? 'Dibaca dengan Gemini AI' : 'Dibaca dengan pembaca bawaan'}</Badge>}
          </div>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Button type="button" onClick={() => scanInput.current?.click()} disabled={reading}><ScanTextIcon aria-hidden /> {reading ? 'Sedang membaca…' : 'Pilih berkas dan isi otomatis'}</Button>
          </div>
          <input ref={scanInput} type="file" accept="application/pdf,.pdf,image/jpeg,image/png,image/webp" className="sr-only" tabIndex={-1} onChange={(e) => readScan(e.target.files?.[0])} />
          {reading && <OcrProgress percent={prog.percent} stage={prog.stage} fileName={files[0]?.name} />}
          {ocr && !reading && (
            <div className="grid items-start gap-3 md:grid-cols-[160px_1fr]">
              {ocr.preview && <img src={ocr.preview} alt="Halaman pertama surat" className="hidden w-full rounded-lg border border-border md:block" />}
              <div className="flex min-w-0 flex-col gap-2">
                {ocr.quality.warnings.map((w) => <Alert key={w} variant="warn">{w}</Alert>)}
                <Alert variant="ok">Isian sudah diisi dari pindaian{ocr.pages && ocr.pages > 1 ? ` (${ocr.pages} halaman)` : ''}. Isian bertanda kuning perlu diperiksa.{signerName && !f.penandatangan_id ? ` Penanda tangan terbaca: ${signerName}, tetapi tidak ditemukan di daftar pengguna.` : ''}</Alert>
              </div>
            </div>
          )}
          <FilePicker files={files} onChange={setFiles} accept=".pdf,.png,.jpg,.jpeg" label="Tambah file lain" hint="PDF, Word, atau foto. Boleh menyusul, tetapi penaklik baru dapat menyetujui setelah draf diunggah." />
          {allowSudahTtd && (
            <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-xl border border-border px-3 text-sm">
              <Checkbox checked={Boolean(f.sudah_ttd)} onCheckedChange={(c) => setF((s) => ({ ...s, sudah_ttd: c === true }))} />
              <span><span className="font-semibold">Surat ini sudah ditandatangani</span><span className="block text-muted-foreground">Untuk mencatat surat lama: file di atas dianggap surat bertanda tangan dan statusnya langsung selesai. Nomor surat wajib diisi.</span></span>
            </label>
          )}
          {errs.sudah_ttd && <p className="text-sm font-medium text-late" role="alert">{errs.sudah_ttd}</p>}
        </CardContent></Card>
      )}
      <Card><CardContent className="grid gap-4 sm:grid-cols-2">
        <Choices className="sm:col-span-2" legend="Nomor surat">
          <RadioGroup value={f.nomor_mode} onValueChange={(v) => setF((s) => ({ ...s, nomor_mode: v as NomorMode }))} className="grid gap-2 sm:grid-cols-2">
            {modes.map((m) => (
              <ChoiceRow key={m.value}><RadioGroupItem value={m.value} /><span className="flex min-w-0 flex-col"><span className="font-semibold">{m.label}</span><span className="text-muted-foreground [overflow-wrap:anywhere]">{m.hint}</span></span></ChoiceRow>
            ))}
          </RadioGroup>
        </Choices>
        {f.nomor_mode === 'manual' && <Field label="Nomor surat" required error={errs.nomor_surat}>{(p) => <><Input {...p} value={f.nomor_surat} onChange={set('nomor_surat')} /><OcrNote ocr={ocr} k="nomor_surat" /></>}</Field>}
        <KlasifikasiField className={f.nomor_mode === 'manual' ? '' : 'sm:col-span-2'} value={f.kode_klasifikasi} onChange={(v) => setF((s) => ({ ...s, kode_klasifikasi: v }))}
          hint={f.nomor_mode === 'otomatis' ? `Mengisi {klasifikasi} pada pola. Kosong: ${pola?.kode_default || 'kode bawaan kantor'}.` : 'Kode di nomor surat, mis. PK.00.00. Terisi sendiri bila tertulis di nomor.'} />
        <Field className="sm:col-span-2" label="Perihal" required error={errs.perihal}>{(p) => <><Textarea {...p} rows={2} value={f.perihal} onChange={set('perihal')} /><OcrNote ocr={ocr} k="perihal" /></>}</Field>
        <Field className="sm:col-span-2" label="Ditujukan kepada" required error={errs.tujuan} hint="Jabatan atau nama penerima, mis. Kepala Satuan Pendidikan.">{(p) => <><Input {...p} value={f.tujuan} onChange={set('tujuan')} /><OcrNote ocr={ocr} k="tujuan" /></>}</Field>
        <InstansiUnitFields instansiLabel="Instansi tujuan" unitLabel="Unit kerja tujuan" instansi={f.instansi} unit={f.unit_kerja}
          onInstansi={(v) => setF((s) => ({ ...s, instansi: v }))} onUnit={(v) => setF((s) => ({ ...s, unit_kerja: v }))} />
        <Field label="Tanggal surat" required error={errs.tgl_surat}>{(p) => <><Input {...p} type="date" value={f.tgl_surat} onChange={set('tgl_surat')} /><OcrNote ocr={ocr} k="tgl_surat" /></>}</Field>
        <Field label="Jenis surat" required>{(p) => <><Combobox {...p} value={f.jenis} onChange={(x) => set('jenis')({ target: { value: x } })} options={withCurrent(jenisList, f.jenis).map((x) => ({ value: x }))} searchPlaceholder="Cari jenis surat…" /><OcrNote ocr={ocr} k="jenis" optional /></>}</Field>
        <Field label="Sifat surat" required>{(p) => <><NativeSelect {...p} value={f.sifat} onChange={set('sifat')}>{withCurrent(sifatList, f.sifat).map((x) => <option key={x}>{x}</option>)}</NativeSelect><OcrNote ocr={ocr} k="sifat" optional /></>}</Field>
        <Field label="Lampiran" hint="Contoh: 1 berkas, 4 lembar.">{(p) => <><Input {...p} value={f.lampiran} onChange={set('lampiran')} /><OcrNote ocr={ocr} k="lampiran" optional /></>}</Field>
        <Field className="sm:col-span-2" label="Ditandatangani oleh">
          {(p) => (
            <Combobox {...p} value={f.penandatangan_id} onChange={(x) => set('penandatangan_id')({ target: { value: x } })} emptyLabel="Tidak dicatat" placeholder="Tidak dicatat"
              searchPlaceholder="Cari nama atau jabatan…" options={signers.map((u) => ({ value: String(u.id), label: u.nama, description: u.jabatan || undefined }))} />
          )}
        </Field>
        <Field className="sm:col-span-2" label="Catatan">{(p) => <Input {...p} value={f.catatan} onChange={set('catatan')} />}</Field>
      </CardContent></Card>
      {extra}
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        {cancel}
        <Button type="submit" disabled={pending || reading}>{pending ? 'Menyimpan…' : submitLabel}</Button>
      </div>
    </form>
  );
}

/** Isian formulir sebagai badan permintaan API. */
export const recordBody = (v: RecordValues) => ({ ...v, sudah_ttd: v.sudah_ttd ? true : undefined, penandatangan_id: v.penandatangan_id ? Number(v.penandatangan_id) : null });

'use client';
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { CameraIcon, ScanTextIcon } from 'lucide-react';
import { toast } from 'sonner';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Combobox } from '@/components/ui/combobox';
import { Input, NativeSelect, Textarea } from '@/components/ui/input';
import { FilePicker } from '@/components/app/file-picker';
import { Field } from '@/components/app/form-field';
import { OcrProgress, useOcrProgress } from '@/components/app/ocr-progress';
import { Page, PageHeader } from '@/components/app/page';
import { useAction } from '@/components/app/use-action';
import { PRIORITAS, SIFAT } from '@/domain/letter-in';
import { REF_KATEGORI } from '@/domain/reference';
import { useRefValues } from '@/features/reference/api';
import { InstansiUnitFields } from '@/features/reference/pickers';
import { api } from '@/lib/api-client';
import { todayIso } from '@/lib/format';

/** Nilai lama yang sudah tidak ada di daftar tetap ditampilkan agar tidak hilang diam-diam. */
const withCurrent = (list: string[], v: string) => (v && !list.includes(v) ? [v, ...list] : list);

const EMPTY = { no_surat: '', tgl_surat: todayIso(), tgl_diterima: todayIso(), asal: '', instansi: '', unit_kerja: '', alamat: '', perihal: '', jenis: 'Surat Dinas', sifat: 'Biasa', prioritas: 'Normal', lampiran: '', catatan: '' };
type Form = typeof EMPTY;
interface Ocr { fields: Record<string, { value: string; conf: number; review?: boolean }>; quality: { meanConf: number; warnings: string[]; engine?: string }; failed?: boolean; preview?: string; pages?: number }

/** Penanda isian hasil foto yang kurang yakin terbaca: kotak kuning dan kalimat "Periksa isian ini". */
function OcrNote({ ocr, k, optional }: { ocr: Ocr | null; k: string; optional?: boolean }) {
  if (!ocr || ocr.failed) return null;
  const c = ocr.fields[k];
  if (c && !c.review) return null;
  if (!c && optional) return null;
  return <p className="rounded-lg bg-warn-soft px-3 py-1 text-xs font-semibold text-warn">{c ? 'Kurang jelas terbaca. Periksa dengan surat aslinya.' : 'Tidak terbaca. Ketik sendiri.'}</p>;
}

/**
 * Catat surat masuk. Susunannya sama dengan Catat Surat Keluar: kartu berkas di atas (pilih berkas lalu isian terisi otomatis),
 * lalu satu kartu isian. Kode klasifikasi tidak diisi: diambil dari nomor surat oleh server.
 */
export function NewLetterInPage() {
  const router = useRouter();
  const [f, setF] = useState<Form>(EMPTY);
  const [files, setFiles] = useState<File[]>([]);
  const [thumb, setThumb] = useState<string | null>(null);
  const [ocr, setOcr] = useState<Ocr | null>(null);
  const [reading, setReading] = useState(false);
  const prog = useOcrProgress();
  const [errs, setErrs] = useState<Partial<Record<keyof Form, string>>>({});
  const scanInput = useRef<HTMLInputElement>(null);
  const camInput = useRef<HTMLInputElement>(null);
  const sifatList = useRefValues('sifat', SIFAT);
  const jenisList = useRefValues('jenis_surat', REF_KATEGORI.jenis_surat.defaults);
  const set = (k: keyof Form) => (e: { target: { value: string } }) => setF((s) => ({ ...s, [k]: e.target.value }));

  // Gambar kecil dari foto dilepas saat diganti atau halaman ditutup.
  useEffect(() => () => { if (thumb?.startsWith('blob:')) URL.revokeObjectURL(thumb); }, [thumb]);

  const readScan = async (file?: File) => {
    if (!file) return;
    const pdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
    if (!pdf && !/^image\/(jpeg|png|webp)$/.test(file.type)) { toast.error('Gunakan foto JPG, PNG, WebP, atau file PDF.'); return; }
    setFiles((cur) => (cur.some((x) => x.name === file.name && x.size === file.size) ? cur : [file, ...cur]));
    setThumb(pdf ? null : URL.createObjectURL(file));
    setReading(true); setOcr(null); prog.start();
    try {
      const r = await api.upload<Ocr>('/ocr/surat-masuk', {}, { foto: file }, prog.onUpload);
      prog.finish();
      setOcr(r);
      if (r.preview) setThumb(r.preview);
      const g = (k: string) => r.fields[k]?.value;
      setF((s) => ({
        ...s, no_surat: g('no_surat') || s.no_surat, tgl_surat: g('tgl_surat') || s.tgl_surat, asal: g('asal') || s.asal,
        instansi: g('instansi') || s.instansi, unit_kerja: g('unit_kerja') || s.unit_kerja, alamat: g('alamat') || s.alamat, perihal: g('perihal') || s.perihal,
        jenis: g('jenis') || s.jenis, sifat: g('sifat') || s.sifat, lampiran: g('lampiran') || s.lampiran,
      }));
      toast.success('Isian diambil dari surat. Periksa sebelum menyimpan.');
    } catch (e) {
      prog.reset();
      toast.error((e as Error).message);
      setOcr({ fields: {}, quality: { warnings: [(e as Error).message], meanConf: 0 }, failed: true });
    } finally {
      setReading(false);
      if (scanInput.current) scanInput.current.value = '';
      if (camInput.current) camInput.current.value = '';
    }
  };

  const save = useAction(() => api.upload<{ id: number; no_agenda: string }>('/letters-in', f, { files }), {
    success: (r) => `Surat dicatat dengan nomor agenda ${r.no_agenda}. Tanda terima siap dicetak.`, keys: ['letters-in', 'dashboard'], onDone: (r) => router.push(`/surat-masuk/${r.id}/tanda-terima?baru=1`),
  });

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const er: typeof errs = {};
    if (!f.perihal.trim()) er.perihal = 'Perihal wajib diisi.';
    if (!f.no_surat.trim()) er.no_surat = 'Nomor surat wajib diisi.';
    if (!f.asal.trim()) er.asal = 'Pengirim wajib diisi.';
    if (f.tgl_diterima < f.tgl_surat) er.tgl_diterima = 'Tanggal diterima tidak boleh sebelum tanggal surat.';
    setErrs(er);
    if (Object.keys(er).length) { toast.error('Ada isian yang perlu dilengkapi. Lihat tulisan merah di formulir.'); return; }
    save.mutate();
  };

  const lowCount = ocr && !ocr.failed ? ['no_surat', 'tgl_surat', 'asal', 'perihal'].filter((k) => !ocr.fields[k] || ocr.fields[k].review).length : 0;

  return (
    <Page className="max-w-3xl">
      <PageHeader back={{ href: '/surat-masuk', label: 'Surat Masuk' }} title="Catat surat masuk"
        intro="Pilih berkas suratnya, lalu sistem mengisi formulir dari halaman pertama. Nomor agenda, batas waktu, dan kode lacak untuk pengirim dibuat otomatis." />
      <form onSubmit={submit} noValidate className="flex flex-col gap-6">
        <Card><CardContent className="flex flex-col gap-3">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="flex min-w-0 flex-col gap-1">
              <h2 className="text-base font-bold">Berkas surat</h2>
              <p className="text-sm text-muted-foreground">Pilih berkas suratnya (PDF atau foto), lalu sistem mengisi formulir dari halaman pertama: nomor, tanggal, pengirim, perihal, jenis, sifat, dan lampiran.</p>
            </div>
            {ocr && !ocr.failed && <Badge tone={ocr.quality.engine === 'gemini' ? 'yellow' : 'neutral'} className="shrink-0">{ocr.quality.engine === 'gemini' ? 'Dibaca dengan Gemini AI' : 'Dibaca dengan pembaca bawaan'}</Badge>}
          </div>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Button type="button" onClick={() => scanInput.current?.click()} disabled={reading}><ScanTextIcon aria-hidden /> {reading ? 'Sedang membaca…' : 'Pilih berkas dan isi otomatis'}</Button>
            <Button type="button" variant="outline" onClick={() => camInput.current?.click()} disabled={reading}><CameraIcon aria-hidden /> Ambil foto</Button>
          </div>
          <input ref={scanInput} type="file" accept="application/pdf,.pdf,image/jpeg,image/png,image/webp" className="sr-only" tabIndex={-1} onChange={(e) => readScan(e.target.files?.[0])} />
          <input ref={camInput} type="file" accept="image/*" capture="environment" className="sr-only" tabIndex={-1} onChange={(e) => readScan(e.target.files?.[0])} />
          {reading && <OcrProgress percent={prog.percent} stage={prog.stage} fileName={files[0]?.name} />}
          {ocr && !reading && (
            <div className="grid items-start gap-3 md:grid-cols-[160px_1fr]">
              {thumb && <img src={thumb} alt="Halaman pertama surat" className="hidden w-full rounded-lg border border-border md:block" />}
              <div className="flex min-w-0 flex-col gap-2">
                {ocr.quality.warnings.map((w) => <Alert key={w} variant="warn">{w}</Alert>)}
                {!ocr.failed && <Alert variant={lowCount ? 'warn' : 'ok'}>{lowCount ? `${lowCount} isian perlu Anda periksa (bertanda kuning). Isian lain terbaca jelas, tetapi tetap cocokkan sebelum menyimpan.` : 'Semua isian utama terbaca jelas. Tetap cocokkan dengan surat sebelum menyimpan.'}{ocr.pages && ocr.pages > 1 ? ` Surat ${ocr.pages} halaman.` : ''}</Alert>}
              </div>
            </div>
          )}
          <FilePicker files={files} onChange={setFiles} accept=".pdf,.png,.jpg,.jpeg,.docx" label="Tambah file lain" hint="PDF, foto, atau Word. Maks 15 MB per file." />
        </CardContent></Card>

        <Card><CardContent className="grid gap-4 sm:grid-cols-2">
          <Field label="Nomor surat" required error={errs.no_surat} hint="Ditulis persis seperti di surat. Kode klasifikasi diambil dari nomor ini.">{(p) => <><Input {...p} value={f.no_surat} onChange={set('no_surat')} /><OcrNote ocr={ocr} k="no_surat" /></>}</Field>
          <Field label="Tanggal surat" required>{(p) => <><Input {...p} type="date" value={f.tgl_surat} onChange={set('tgl_surat')} /><OcrNote ocr={ocr} k="tgl_surat" /></>}</Field>
          <Field className="sm:col-span-2" label="Perihal" required error={errs.perihal}>{(p) => <><Textarea {...p} rows={2} value={f.perihal} onChange={set('perihal')} /><OcrNote ocr={ocr} k="perihal" /></>}</Field>
          <Field className="sm:col-span-2" label="Pengirim (nama atau jabatan)" required error={errs.asal} hint="Contoh: Kepala Sekolah.">{(p) => <><Input {...p} value={f.asal} onChange={set('asal')} /><OcrNote ocr={ocr} k="asal" /></>}</Field>
          <InstansiUnitFields instansiLabel="Instansi pengirim" unitLabel="Unit kerja pengirim" instansi={f.instansi} unit={f.unit_kerja}
            onInstansi={(v, hit) => setF((cur) => ({ ...cur, instansi: v, alamat: hit && !cur.alamat ? hit.alamat || '' : cur.alamat }))}
            onUnit={(v) => setF((cur) => ({ ...cur, unit_kerja: v }))} notes={{ instansi: <OcrNote ocr={ocr} k="instansi" /> }} />
          <Field className="sm:col-span-2" label="Alamat pengirim">{(p) => <Input {...p} value={f.alamat} onChange={set('alamat')} />}</Field>
          <Field label="Jenis surat" required hint="Nota Dinas, Surat Tugas, Undangan, dan lainnya.">{(p) => <><Combobox {...p} value={f.jenis} onChange={(x) => set('jenis')({ target: { value: x } })} options={withCurrent(jenisList, f.jenis).map((x) => ({ value: x }))} searchPlaceholder="Cari jenis surat…" /><OcrNote ocr={ocr} k="jenis" optional /></>}</Field>
          <Field label="Sifat surat" required>{(p) => <><NativeSelect {...p} value={f.sifat} onChange={set('sifat')}>{withCurrent(sifatList, f.sifat).map((x) => <option key={x}>{x}</option>)}</NativeSelect><OcrNote ocr={ocr} k="sifat" optional /></>}</Field>
          <Field label="Lampiran" hint="Contoh: 1 berkas.">{(p) => <><Input {...p} value={f.lampiran} onChange={set('lampiran')} /><OcrNote ocr={ocr} k="lampiran" optional /></>}</Field>
          <Field label="Tanggal diterima" required error={errs.tgl_diterima}>{(p) => <Input {...p} type="date" value={f.tgl_diterima} onChange={set('tgl_diterima')} />}</Field>
          <Field label="Prioritas" required hint="Menentukan batas waktu penyelesaian.">{(p) => <NativeSelect {...p} value={f.prioritas} onChange={set('prioritas')}>{PRIORITAS.map((x) => <option key={x}>{x}</option>)}</NativeSelect>}</Field>
          <Field className="sm:col-span-2" label="Catatan penerimaan">{(p) => <Input {...p} value={f.catatan} onChange={set('catatan')} />}</Field>
        </CardContent></Card>

        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button asChild variant="outline" className="no-underline"><Link href="/surat-masuk">Batal</Link></Button>
          <Button type="submit" disabled={save.isPending || reading}>{save.isPending ? 'Menyimpan…' : 'Simpan dan beri nomor agenda'}</Button>
        </div>
      </form>
    </Page>
  );
}

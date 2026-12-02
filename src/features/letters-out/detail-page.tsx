'use client';
import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input, NativeSelect, Textarea } from '@/components/ui/input';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { ActionDialog } from '@/components/app/action-dialog';
import { DeleteDialog } from '@/components/app/delete-dialog';
import { Discussion } from '@/components/app/discussion';
import { FileList } from '@/components/app/file-list';
import { FilePicker } from '@/components/app/file-picker';
import { ChoiceRow, Choices, Field } from '@/components/app/form-field';
import { NextStep, OtherActions, type NextStepInfo } from '@/components/app/next-step';
import { Page, PageHeader, Section } from '@/components/app/page';
import { Async } from '@/components/app/states';
import { Stamp, StatusOut } from '@/components/app/status';
import { Steps } from '@/components/app/steps';
import { useAction } from '@/components/app/use-action';
import { useUser } from '@/components/app/user-context';
import { METODE_KIRIM, OUT_DONE, OUT_REVISI, type StatusOut as StatusOutKey } from '@/domain/letter-out';
import { useRefValues } from '@/features/reference/api';
import { api } from '@/lib/api-client';
import { fmtDate, fmtDateTime, todayIso } from '@/lib/format';
import { KEYS, useLetterOut, type LetterOutDetail } from './api';
import { RecordForm, recordBody } from './record-form';

type Dlg = 'edit' | 'upload' | 'send' | 'cancel' | 'periksa' | 'paraf' | 'ttd' | 'hapus' | null;
type Kind = 'DRAF' | 'PARAF' | 'TTD' | 'PENDUKUNG';

const AKSI: Record<string, string> = {
  PENAKLIK_SETUJU: 'Disetujui penaklik', PENAKLIK_REVISI: 'Penaklik meminta revisi', PARAF: 'Diparaf pejabat', PEJABAT_REVISI: 'Pejabat meminta revisi', SELESAI: 'Ditandatangani, selesai',
  // Riwayat persetujuan dari versi lama aplikasi.
  AJUKAN: 'Diajukan untuk persetujuan', AJUKAN_REVIEW: 'Diajukan untuk diperiksa', REVIEW_LANJUT: 'Pemeriksaan selesai, diteruskan ke pimpinan',
  REVIEW_REVISI: 'Dikembalikan pemeriksa untuk diperbaiki', SETUJU: 'Disetujui dan diberi nomor', REVISI: 'Dikembalikan untuk diperbaiki', TOLAK: 'Ditolak',
  TTD: 'Dokumen bertanda tangan diunggah', KIRIM: 'Pengiriman dicatat',
};
const KIND_LABEL: Record<Kind, string> = { DRAF: 'draf surat', PARAF: 'pindaian surat berparaf', TTD: 'pindaian surat bertanda tangan', PENDUKUNG: 'dokumen pendukung' };

const has = (d: LetterOutDetail, kategori: string) => d.attachments.some((a) => a.kategori === kategori);

/** Catatan revisi terakhir dari pemeriksa, agar pembuat surat langsung tahu apa yang harus diperbaiki. */
const lastRevision = (d: LetterOutDetail) => [...d.approvals].reverse().find((a) => a.aksi === 'PENAKLIK_REVISI' || a.aksi === 'PEJABAT_REVISI');

/** Satu langkah berikutnya menurut tahap surat dan peran pengguna. */
function nextStep(d: LetterOutDetail, open: (k: Dlg) => void): NextStepInfo {
  const l = d.letter; const c = d.can; const s = l.status as StatusOutKey;
  if (s === 'DIBATALKAN') return { quiet: true, title: 'Surat ini dibatalkan', desc: l.batal_alasan || undefined };
  if (s === 'DIKIRIM') return { quiet: true, title: 'Surat sudah dikirim', desc: `${l.sent_method ? `Lewat ${l.sent_method.toLowerCase()}` : 'Pengiriman dicatat'}${l.sent_at ? `, ${fmtDate(l.sent_at)}` : ''}.` };
  if (s === 'SELESAI') return c.kirim
    ? { title: 'Surat sudah ditandatangani. Catat pengirimannya.', desc: 'Catat cara dan tanggal surat dikirim kepada tujuan (boleh dilewati bila diambil langsung).', primary: { label: 'Catat Pengiriman', onClick: () => open('send') } }
    : { quiet: true, title: 'Surat sudah selesai ditandatangani', desc: 'Pembuat surat atau Tata Usaha mencatat pengirimannya.' };
  if (s === 'DICATAT') {
    if (c.periksa) return { title: 'Surat dari seksi menunggu pemeriksaan Anda', desc: has(d, 'DRAF') ? 'Periksa draf, lalu setujui atau minta revisi dengan catatan.' : 'Draf belum diunggah. Anda dapat meminta revisi agar seksi mengunggahnya.', primary: { label: 'Periksa Surat', onClick: () => open('periksa') } };
    if (!has(d, 'DRAF') && c.kategori.includes('DRAF')) return { title: 'Unggah draf surat', desc: 'Penaklik baru dapat memeriksa setelah draf diunggah.', primary: { label: 'Unggah Draf', onClick: () => open('upload') } };
    return { quiet: true, title: 'Menunggu pemeriksaan penaklik', desc: 'Tidak ada yang perlu Anda lakukan sekarang.' };
  }
  if (OUT_REVISI.includes(s)) {
    const r = lastRevision(d);
    const dari = s === 'REVISI_PENAKLIK' ? 'penaklik' : 'pejabat';
    return c.ajukan
      ? { title: 'Surat perlu direvisi', desc: r?.catatan ? `Catatan ${dari}: "${r.catatan}". Perbaiki data, unggah draf revisi, lalu ajukan kembali.` : `Perbaiki sesuai permintaan ${dari}, unggah draf revisi, lalu ajukan kembali.`, primary: { label: 'Revisi dan Ajukan Kembali', onClick: () => open('edit') } }
      : { quiet: true, title: `Menunggu revisi dari pembuat surat`, desc: r?.catatan ? `Catatan ${dari}: "${r.catatan}"` : undefined };
  }
  if (s === 'PEMERIKSAAN_PEJABAT') return c.paraf
    ? { title: 'Periksa dan paraf surat ini', desc: 'Periksa surat fisik, paraf, lalu unggah pindaiannya. Bila perlu diperbaiki, minta revisi dengan catatan.', primary: { label: 'Periksa dan Paraf', onClick: () => open('paraf') } }
    : { quiet: true, title: 'Menunggu pemeriksaan dan paraf pejabat', desc: 'Surat sudah disetujui penaklik.' };
  if (s === 'MENUNGGU_TTD') return c.ttd
    ? { title: 'Surat fisik di sekretaris pimpinan, menunggu tanda tangan kepala instansi', desc: 'Setelah ditandatangani, unggah pindaian surat bertanda tangan. Status surat menjadi selesai.', primary: { label: 'Unggah Surat Bertanda Tangan', onClick: () => open('ttd') } }
    : { quiet: true, title: 'Menunggu tanda tangan kepala instansi', desc: 'Surat fisik diserahkan kepada sekretaris pimpinan.' };
  return { quiet: true, title: 'Tidak ada yang perlu Anda lakukan sekarang' };
}

/** Unggah dokumen satu jenis: draf, pindaian paraf, pindaian tanda tangan, atau pendukung. */
function UploadDialog({ id, kind, onClose }: { id: number; kind: Kind; onClose: () => void }) {
  const [files, setFiles] = useState<File[]>([]);
  const [err, setErr] = useState('');
  const act = useAction(() => api.upload(`/letters-out/${id}/lampiran`, { kategori: kind }, { files }), { success: `${KIND_LABEL[kind][0].toUpperCase()}${KIND_LABEL[kind].slice(1)} sudah tersimpan.`, keys: KEYS, onDone: onClose });
  return (
    <ActionDialog open onOpenChange={(o) => !o && onClose()} title={`Unggah ${KIND_LABEL[kind]}`} error={err || act.error?.message}
      description="File dengan nama yang sama menjadi versi baru; versi lama tidak hilang."
      confirmLabel="Simpan" pending={act.isPending}
      onConfirm={() => { if (!files.length) { setErr('Pilih minimal satu file.'); return; } setErr(''); act.mutate(); }}>
      <FilePicker files={files} onChange={setFiles} accept={kind === 'DRAF' || kind === 'PENDUKUNG' ? undefined : '.pdf,.png,.jpg,.jpeg'} />
    </ActionDialog>
  );
}

/** Keputusan pemeriksa: setuju atau minta revisi (catatan wajib). Untuk paraf, pindaian surat berparaf diunggah di sini. */
function DecisionDialog({ id, who, onClose, withScan }: { id: number; who: 'penaklik' | 'pejabat'; onClose: () => void; withScan?: boolean }) {
  const [aksi, setAksi] = useState<'setuju' | 'revisi'>('setuju');
  const [catatan, setCatatan] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [err, setErr] = useState('');
  const act = useAction(() => (withScan ? api.upload(`/letters-out/${id}/paraf`, { aksi, catatan }, { files: aksi === 'setuju' ? files : [] }) : api.post(`/letters-out/${id}/periksa`, { aksi, catatan })), {
    success: aksi === 'setuju' ? (withScan ? 'Surat diparaf. Serahkan surat fisik kepada sekretaris pimpinan.' : 'Surat disetujui dan diteruskan kepada pejabat.') : 'Permintaan revisi sudah dikirim kepada pembuat surat.',
    keys: KEYS, onDone: onClose,
  });
  return (
    <ActionDialog open onOpenChange={(o) => !o && onClose()} title={who === 'penaklik' ? 'Periksa surat dari seksi' : 'Periksa dan paraf surat'} error={err || act.error?.message}
      confirmLabel={aksi === 'setuju' ? (withScan ? 'Simpan Paraf' : 'Setujui Surat') : 'Minta Revisi'} pending={act.isPending}
      onConfirm={() => {
        if (aksi === 'revisi' && !catatan.trim()) return setErr('Tulis bagian yang perlu direvisi.');
        if (aksi === 'setuju' && withScan && !files.length) return setErr('Unggah pindaian surat yang sudah diparaf.');
        setErr(''); act.mutate();
      }}>
      <Choices legend="Keputusan">
        <RadioGroup value={aksi} onValueChange={(v) => setAksi(v as 'setuju' | 'revisi')}>
          <ChoiceRow><RadioGroupItem value="setuju" /><span><span className="font-semibold">{withScan ? 'Setuju dan paraf' : 'Setujui'}</span><span className="block text-muted-foreground">{who === 'penaklik' ? 'Lanjut ke pemeriksaan pejabat.' : 'Surat fisik diserahkan ke sekretaris pimpinan untuk ditandatangani kepala instansi.'}</span></span></ChoiceRow>
          <ChoiceRow><RadioGroupItem value="revisi" /><span><span className="font-semibold">Perlu revisi</span><span className="block text-muted-foreground">Dikembalikan kepada pembuat surat untuk diperbaiki.</span></span></ChoiceRow>
        </RadioGroup>
      </Choices>
      {aksi === 'setuju' && withScan && <div className="flex flex-col gap-2"><span className="font-bold">Pindaian surat berparaf <span className="font-normal text-muted-foreground">(wajib)</span></span><FilePicker files={files} onChange={setFiles} accept=".pdf,.png,.jpg,.jpeg" /></div>}
      <Field label={aksi === 'revisi' ? 'Bagian yang perlu direvisi' : 'Catatan'} required={aksi === 'revisi'}>{(p) => <Textarea {...p} rows={3} value={catatan} onChange={(e) => setCatatan(e.target.value)} />}</Field>
    </ActionDialog>
  );
}

/** Sekretaris pimpinan atau TU: unggah surat bertanda tangan kepala instansi, isi nomor bila belum ada. */
function CompleteDialog({ d, onClose }: { d: LetterOutDetail; onClose: () => void }) {
  const l = d.letter;
  const [files, setFiles] = useState<File[]>([]);
  const [mode, setMode] = useState<'manual' | 'otomatis'>('manual');
  const [nomor, setNomor] = useState('');
  const [err, setErr] = useState('');
  const act = useAction(() => api.upload(`/letters-out/${l.id}/selesaikan`, l.nomor_surat ? {} : { nomor_mode: mode, nomor_surat: mode === 'manual' ? nomor : undefined }, { files }), {
    success: 'Surat sudah ditandatangani dan dinyatakan selesai.', keys: KEYS, onDone: onClose,
  });
  const signed = has(d, 'TTD');
  return (
    <ActionDialog open onOpenChange={(o) => !o && onClose()} title="Surat sudah ditandatangani kepala instansi" error={err || act.error?.message}
      description="Unggah pindaian surat bertanda tangan. Setelah itu status surat menjadi selesai." confirmLabel="Simpan dan Selesaikan" pending={act.isPending}
      onConfirm={() => {
        if (!l.nomor_surat && mode === 'manual' && !nomor.trim()) return setErr('Tulis nomor surat seperti yang tertera di surat.');
        if (!files.length && !signed) return setErr('Unggah pindaian surat bertanda tangan.');
        setErr(''); act.mutate();
      }}>
      <div className="flex flex-col gap-2"><span className="font-bold">Pindaian surat bertanda tangan {!signed && <span className="font-normal text-muted-foreground">(wajib)</span>}</span><FilePicker files={files} onChange={setFiles} accept=".pdf,.png,.jpg,.jpeg" /></div>
      {l.nomor_surat ? <p>Nomor surat: <strong>{l.nomor_surat}</strong></p> : (
        <Choices legend="Nomor surat" hint="Surat ini belum bernomor.">
          <RadioGroup value={mode} onValueChange={(v) => setMode(v as 'manual' | 'otomatis')}>
            <ChoiceRow><RadioGroupItem value="manual" /><span>Ketik nomor yang tertera di surat</span></ChoiceRow>
            <ChoiceRow><RadioGroupItem value="otomatis" /><span>Ambil nomor urut berikutnya</span></ChoiceRow>
          </RadioGroup>
          {mode === 'manual' && <Field label="Nomor surat" required>{(p) => <Input {...p} value={nomor} onChange={(e) => setNomor(e.target.value)} />}</Field>}
        </Choices>
      )}
    </ActionDialog>
  );
}

function SendDialog({ id, onClose }: { id: number; onClose: () => void }) {
  const metodeKirim = useRefValues('metode_kirim', METODE_KIRIM);
  const [metode, setMetode] = useState('Surat resmi');
  const [tanggal, setTanggal] = useState(todayIso());
  const [catatan, setCatatan] = useState('');
  const act = useAction(() => api.post(`/letters-out/${id}/kirim`, { metode, tanggal, catatan }), { success: 'Pengiriman sudah dicatat.', keys: KEYS, onDone: onClose });
  return (
    <ActionDialog open onOpenChange={(o) => !o && onClose()} title="Catat pengiriman surat" confirmLabel="Simpan Catatan Pengiriman" pending={act.isPending} error={act.error?.message} onConfirm={() => act.mutate()}>
      <Field label="Dikirim lewat" required>{(p) => <NativeSelect {...p} value={metode} onChange={(e) => setMetode(e.target.value)}>{metodeKirim.map((m) => <option key={m}>{m}</option>)}</NativeSelect>}</Field>
      <Field label="Tanggal dikirim" required>{(p) => <Input {...p} type="date" value={tanggal} onChange={(e) => setTanggal(e.target.value)} />}</Field>
      <Field label="Catatan">{(p) => <Textarea {...p} value={catatan} onChange={(e) => setCatatan(e.target.value)} placeholder="Contoh: Dikirim lewat email ke tata usaha sekolah." />}</Field>
    </ActionDialog>
  );
}

function CancelDialog({ id, onClose }: { id: number; onClose: () => void }) {
  const [alasan, setAlasan] = useState('');
  const [err, setErr] = useState('');
  const act = useAction(() => api.post(`/letters-out/${id}/batal`, { alasan }), { success: 'Surat dibatalkan.', keys: KEYS, onDone: onClose });
  return (
    <ActionDialog open onOpenChange={(o) => !o && onClose()} title="Batalkan surat keluar ini?" danger confirmLabel="Batalkan Surat" pending={act.isPending} error={err}
      description="Catatan surat tetap tersimpan dengan status Dibatalkan. Nomornya tidak dipakai ulang."
      onConfirm={() => { if (!alasan.trim()) { setErr('Tulis alasan pembatalan.'); return; } setErr(''); act.mutate(); }}>
      <Field label="Alasan" required>{(p) => <Textarea {...p} rows={3} value={alasan} onChange={(e) => setAlasan(e.target.value)} />}</Field>
    </ActionDialog>
  );
}

/** Ubah data. Saat revisi: draf revisi diunggah dan surat diajukan kembali ke pemeriksa yang meminta revisi. */
function EditDialog({ d, onClose }: { d: LetterOutDetail; onClose: () => void }) {
  const l = d.letter;
  const revisi = OUT_REVISI.includes(l.status as StatusOutKey);
  const [ajukan, setAjukan] = useState(revisi);
  const act = useAction((v: { body: Record<string, unknown>; files: File[] }) => api.uploadPut(`/letters-out/${l.id}`, { ...v.body, ajukan }, { files: v.files }), {
    success: revisi && ajukan ? 'Revisi disimpan dan diajukan kembali.' : 'Data surat sudah diperbarui.', keys: KEYS, onDone: onClose,
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:w-[min(760px,calc(100vw-32px))]">
        <DialogHeader><DialogTitle>{revisi ? 'Revisi surat' : 'Lengkapi data surat'}</DialogTitle><DialogDescription>{revisi ? 'Perbaiki data sesuai catatan pemeriksa dan unggah draf revisinya.' : 'Isi nomor dan tanggal surat sebelum ditandatangani.'}</DialogDescription></DialogHeader>
        <DialogBody>
          <RecordForm existingNomor={l.nomor_surat} withFiles={revisi} fileTitle="Draf revisi" pending={act.isPending} submitLabel={revisi && ajukan ? 'Simpan dan Ajukan Kembali' : 'Simpan Perubahan'}
            initial={{
              nomor_mode: l.nomor_surat ? 'tetap' : 'manual', nomor_surat: '', kode_klasifikasi: l.kode_klasifikasi || '', tgl_surat: l.tgl_surat, jenis: l.jenis, sifat: l.sifat,
              perihal: l.perihal, tujuan: l.tujuan, instansi: l.instansi || '', unit_kerja: l.unit_kerja || '', lampiran: l.lampiran || '', penandatangan_id: l.penandatangan_id ? String(l.penandatangan_id) : '', catatan: l.catatan || '',
            }}
            extra={revisi ? <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm"><Checkbox checked={ajukan} onCheckedChange={(c) => setAjukan(c === true)} /> Ajukan kembali setelah disimpan</label> : null}
            onSubmit={(v, files) => act.mutate({ body: recordBody(v), files })}
            cancel={<Button type="button" variant="outline" onClick={onClose}>Batal</Button>} />
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}

function Detail({ d }: { d: LetterOutDetail }) {
  const user = useUser();
  const router = useRouter();
  const l = d.letter; const c = d.can; const s = l.status as StatusOutKey;
  const [dlg, setDlg] = useState<Dlg>(null);
  const [kind, setKind] = useState<Kind>('PENDUKUNG');
  const close = () => setDlg(null);
  const upload = (k: Kind) => { setKind(k); setDlg('upload'); };
  const step = nextStep(d, (k) => (k === 'upload' ? upload(c.kategori.includes('DRAF') ? 'DRAF' : 'PENDUKUNG') : setDlg(k)));
  const others = [
    c.edit && step.primary?.label !== 'Revisi dan Ajukan Kembali' && { label: s === 'MENUNGGU_TTD' ? 'Lengkapi Nomor dan Tanggal' : 'Ubah Data Surat', desc: 'Perbaiki nomor, perihal, tujuan, atau tanggal.', onClick: () => setDlg('edit') },
    c.kategori.includes('DRAF') && { label: 'Unggah Draf Surat', desc: 'Unggah draf baru atau versi revisi.', onClick: () => upload('DRAF') },
    c.kategori.includes('PARAF') && { label: 'Ganti Pindaian Berparaf', desc: 'Unggah versi baru pindaian surat berparaf.', onClick: () => upload('PARAF') },
    c.kategori.includes('TTD') && has(d, 'TTD') && { label: 'Ganti Pindaian Bertanda Tangan', desc: 'Unggah versi baru pindaian bertanda tangan.', onClick: () => upload('TTD') },
    c.unggah && !OUT_DONE.includes(s) && { label: 'Tambah Dokumen Pendukung', desc: 'Lampirkan file lain untuk surat ini.', onClick: () => upload('PENDUKUNG') },
    c.batal && { label: 'Batalkan Surat', desc: 'Surat tidak jadi dikirim.', onClick: () => setDlg('cancel'), danger: true },
    c.hapus && { label: 'Pindahkan ke Tempat Sampah', desc: 'Surat disembunyikan dan dapat dipulihkan.', onClick: () => setDlg('hapus'), danger: true },
  ].filter((x): x is { label: string; desc: string; onClick: () => void; danger?: boolean } => Boolean(x));
  const group = (kategori: string[]) => d.attachments.filter((a) => kategori.includes(a.kategori));
  const rest = d.attachments.filter((a) => !['DRAF', 'PARAF', 'TTD'].includes(a.kategori));
  const rank = (['DICATAT', 'PEMERIKSAAN_PEJABAT', 'MENUNGGU_TTD', 'SELESAI', 'DIKIRIM'] as string[]).indexOf(s === 'REVISI_PENAKLIK' ? 'DICATAT' : s === 'REVISI_PEJABAT' ? 'PEMERIKSAAN_PEJABAT' : s);
  return (
    <>
      <PageHeader back={{ href: '/surat-keluar', label: 'Surat Keluar' }} title={l.perihal}
        meta={<><Stamp>{l.no_agenda}</Stamp><StatusOut status={l.status} />{l.nomor_surat && <span className="text-sm font-semibold">Nomor {l.nomor_surat}</span>}</>}>
        <OtherActions items={others} />
      </PageHeader>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="flex min-w-0 flex-col gap-6">
          <NextStep step={step} />
          <Section title={`Draf dari seksi (${group(['DRAF']).length})`}><FileList files={group(['DRAF'])} empty="Belum ada draf yang diunggah." /></Section>
          {(group(['PARAF']).length > 0 || s === 'PEMERIKSAAN_PEJABAT') && <Section title="Surat berparaf pejabat"><FileList files={group(['PARAF'])} empty="Belum ada pindaian surat berparaf." /></Section>}
          <Section title="Surat bertanda tangan"><FileList files={group(['TTD'])} empty="Belum ada pindaian surat yang sudah ditandatangani." /></Section>
          {rest.length > 0 && <Section title={`Dokumen lain (${rest.length})`}><FileList files={rest} /></Section>}
          <Section title="Catatan dan riwayat">
            <Card><CardContent><Discussion base={`/letters-out/${l.id}`} queryKey={['out', String(l.id)]} canWrite={c.komentar && user.role !== 'viewer'} /></CardContent></Card>
          </Section>
        </div>

        <aside className="flex flex-col gap-6">
          <Section title="Data surat">
            <Card><CardContent className="flex flex-col gap-4">
              <dl className="flex flex-col gap-2 text-sm">
                {([
                  ['Kepada', [l.tujuan, l.unit_kerja, l.instansi].filter(Boolean).join(', ')], ['Tanggal surat', fmtDate(l.tgl_surat)], ['Jenis', l.jenis], ['Klasifikasi', l.kode_klasifikasi || '-'], ['Sifat', l.sifat], ['Lampiran', l.lampiran || '-'],
                  ['Ditandatangani oleh', d.signer ? `${d.signer.nama}${d.signer.jabatan ? `, ${d.signer.jabatan}` : ''}` : '-'], ['Dicatat oleh', l.pembuat],
                  ...(l.catatan ? [['Catatan', l.catatan]] : []),
                ] as [string, string][]).map(([k, v]) => (
                  <div key={k} className="flex flex-col"><dt className="text-muted-foreground">{k}</dt><dd className="break-words font-medium">{v}</dd></div>
                ))}
                {d.asal && <div className="flex flex-col"><dt className="text-muted-foreground">Balasan untuk</dt><dd><Link href={`/surat-masuk/${d.asal.id}`}>{d.asal.perihal}</Link></dd></div>}
              </dl>
              {s === 'DIBATALKAN' ? <Alert variant="late">Dibatalkan{l.batal_alasan ? `: ${l.batal_alasan}` : ''}</Alert> : (
                <Steps label="Tahapan surat keluar" items={[
                  { key: 'seksi', label: 'Diunggah seksi', done: true },
                  { key: 'penaklik', label: 'Disetujui penaklik', done: rank >= 1 },
                  { key: 'pejabat', label: 'Diparaf pejabat', done: rank >= 2 },
                  { key: 'ttd', label: 'Ditandatangani kepala instansi', done: rank >= 3 },
                  { key: 'kirim', label: 'Dikirim', done: s === 'DIKIRIM' },
                ]} />
              )}
            </CardContent></Card>
          </Section>
          {d.approvals.length > 0 && (
            <Section title="Riwayat pemeriksaan">
              <ol className="flex flex-col rounded-2xl border border-border bg-card px-4 py-1 shadow-(--shadow-card)">
                {[...d.approvals].reverse().map((a) => (
                  <li key={a.id} className="flex flex-col gap-0.5 border-t border-line py-3 text-sm first:border-t-0">
                    <span className="font-semibold">{AKSI[a.aksi] || a.aksi}</span>
                    <span className="text-muted-foreground">{fmtDateTime(a.created_at)}, {a.user_nama}</span>
                    {a.catatan && <p className="mt-1 rounded-md bg-muted px-3 py-2">{a.catatan}</p>}
                  </li>
                ))}
              </ol>
            </Section>
          )}
        </aside>
      </div>

      {dlg === 'edit' && <EditDialog d={d} onClose={close} />}
      {dlg === 'upload' && <UploadDialog id={l.id} kind={kind} onClose={close} />}
      {dlg === 'periksa' && <DecisionDialog id={l.id} who="penaklik" onClose={close} />}
      {dlg === 'paraf' && <DecisionDialog id={l.id} who="pejabat" withScan onClose={close} />}
      {dlg === 'ttd' && <CompleteDialog d={d} onClose={close} />}
      {dlg === 'send' && <SendDialog id={l.id} onClose={close} />}
      {dlg === 'cancel' && <CancelDialog id={l.id} onClose={close} />}
      {dlg === 'hapus' && (
        <DeleteDialog open onOpenChange={(o) => !o && close()} title="Pindahkan surat ke tempat sampah?" withReason path={`/letters-out/${l.id}`} keys={['letters-out', 'letter-out', 'dashboard', 'arsip']} success="Surat dipindahkan ke tempat sampah." confirmLabel="Pindahkan ke Tempat Sampah"
          description="Surat hilang dari daftar, arsip, dan pencarian, tetapi dokumen dan riwayatnya tetap utuh. Tata Usaha atau admin dapat memulihkannya dari Tempat Sampah." onDone={() => router.push('/surat-keluar')} />
      )}
    </>
  );
}

export function LetterOutDetailPage({ id }: { id: string }) {
  const q = useLetterOut(id);
  return <Page wide><Async q={q} isEmpty={() => false} loadingLabel="Membuka surat…">{(d) => <Detail d={d} />}</Async></Page>;
}

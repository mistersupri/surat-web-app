'use client';
import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Discussion } from '@/components/app/discussion';
import { FileList } from '@/components/app/file-list';
import { NextStep, OtherActions, type NextStepInfo } from '@/components/app/next-step';
import { Page, PageHeader, Section } from '@/components/app/page';
import { Async, Empty } from '@/components/app/states';
import { Deadline, Stamp, StatusDisp, StatusIn, StatusOut, StatusTask } from '@/components/app/status';
import { Steps } from '@/components/app/steps';
import { useAction } from '@/components/app/use-action';
import { useUser } from '@/components/app/user-context';
import { can as roleCan, type PublicUser } from '@/domain/roles';
import { api } from '@/lib/api-client';
import { fmtDate, fmtDateTime } from '@/lib/format';
import { KEYS, useLetterIn, type DispositionView, type LetterInDetail } from './api';
import { ConfirmDialog, DisposeDialog, EditDialog, FinishDialog, QrDialog, ReturnDialog, ReviewDialog, TaskDialog, TrackDialog, UploadDialog } from './dialogs';
import { DeleteDialog } from '@/components/app/delete-dialog';

type DialogKey = 'dispose' | 'forwardDisp' | 'return' | 'task' | 'upload' | 'uploadDisp' | 'confirm' | 'finish' | 'edit' | 'qr' | 'track' | 'review' | 'delete';
type Run = { submit: () => void; accept: (id: number) => void; archive: () => void; open: (k: DialogKey, disp?: DispositionView) => void };

/** Apa yang perlu dilakukan pengguna ini sekarang pada surat ini. */
function nextStep(d: LetterInDetail, user: PublicUser, run: Run): NextStepInfo {
  const l = d.letter;
  const can = d.can;
  const open = d.tasks.filter((t) => !['SELESAI', 'DIBATALKAN'].includes(t.status));
  const mine = open.filter((t) => t.pic_user_id === user.id);
  const myNew = d.dispositions.find((x) => d.holds.includes(x.id) && x.status === 'BARU');
  const hasDisposisi = d.attachments.some((a) => a.kategori === 'DISPOSISI');
  if (l.status === 'DIARSIPKAN') return { quiet: true, title: 'Surat ini sudah diarsipkan', desc: 'Semua dokumen dan riwayatnya tetap dapat dibuka di bawah.' };
  if (l.status === 'SELESAI') return can.arsipkan
    ? { title: 'Surat sudah selesai. Simpan ke arsip.', desc: 'Surat akan tersusun di Arsip menurut tahun dan bulan.', primary: { label: 'Simpan ke Arsip', onClick: run.archive } }
    : { quiet: true, title: 'Surat ini sudah selesai', desc: 'Tata Usaha akan menyimpannya ke arsip.' };
  if (l.status === 'PERLU_REVISI' && can.edit) return { title: 'Surat perlu direvisi', desc: l.catatan_revisi ? `Catatan penaklik: "${l.catatan_revisi}". Perbaiki data, unggah berkas revisi, lalu ajukan kembali.` : 'Penaklik meminta revisi. Perbaiki data, unggah berkas revisi, lalu ajukan kembali.', primary: { label: 'Revisi Surat', onClick: () => run.open('edit') } };
  if (can.ajukan) return { title: 'Ajukan surat ini untuk ditinjau', desc: 'Surat sudah dicatat. Penaklik akan meninjau dan menyetujuinya, atau meminta revisi.', primary: { label: 'Ajukan untuk Ditinjau', onClick: run.submit } };
  if (can.tinjau) return { title: 'Surat ini menunggu tinjauan Anda', desc: 'Setujui agar dibuatkan surat disposisi, atau minta revisi dengan catatan.', primary: { label: 'Tinjau Surat', onClick: () => run.open('review') } };
  if (l.status === 'MENUNGGU_TINJAUAN') return { quiet: true, title: 'Menunggu tinjauan penaklik', desc: 'Surat sudah diajukan. Tidak ada yang perlu Anda lakukan sekarang.' };
  if (can.terima && myNew) return { title: 'Anda menerima disposisi baru', desc: `Dari ${myNew.dari_nama}: "${myNew.instruksi}". Tekan tombol untuk menyatakan Anda sudah menerimanya.`, primary: { label: 'Terima Disposisi', onClick: () => run.accept(myNew.id) } };
  if (l.status === 'MENUNGGU_DISPOSISI' && can.disposisi && !hasDisposisi) return { title: 'Buat dan unggah surat disposisi', desc: 'Surat sudah disetujui. Cetak lembar disposisi, minta ditandatangani, lalu unggah pindaiannya. Bila ada revisi, unggah versi barunya.', primary: { label: 'Unggah Surat Disposisi', onClick: () => run.open('uploadDisp') } };
  if (l.status === 'MENUNGGU_DISPOSISI' && can.disposisi) return { title: 'Serahkan surat disposisi kepada pejabat atau koordinator', desc: 'Surat disposisi sudah diunggah. Catat siapa penerimanya, apa yang harus dilakukan, dan batas waktunya.', primary: { label: 'Serahkan Disposisi', onClick: () => run.open('dispose') } };
  if (mine.length) return { title: `Anda sedang mengerjakan ${mine.length} tugas dari surat ini`, desc: `Batas waktu terdekat ${fmtDate(mine.map((t) => t.deadline || '').filter(Boolean).sort()[0])}.`, primary: { label: 'Buka Tugas Saya', href: `/tugas/${mine[0].id}` } };
  if (can.tugaskan && d.tasks.length === 0 && d.holds.length > 0) return { title: 'Bagikan pekerjaan ke pegawai', desc: 'Tentukan siapa yang mengerjakan dan batas waktunya.', primary: { label: 'Tugaskan Pegawai', onClick: () => run.open('task') } };
  if (can.selesaikan && d.syarat.ok) return { title: 'Semua syarat sudah terpenuhi', desc: 'Tugas selesai, balasan terkirim, dan pengirim sudah dikabari.', primary: { label: 'Nyatakan Surat Selesai', onClick: () => run.open('finish') } };
  if (can.konfirmasi && d.tasks.length > 0 && open.length === 0 && d.confirmations.length === 0) return { title: 'Kabari pengirim surat', desc: 'Semua tugas sudah selesai. Catat bahwa pengirim sudah diberi tahu hasilnya.', primary: { label: 'Catat Kabar ke Pengirim', onClick: () => run.open('confirm') } };
  if (open.length) return { quiet: true, title: `Menunggu ${[...new Set(open.map((t) => t.pic_nama))].join(', ')}`, desc: `${open.length} tugas belum selesai. Tidak ada yang perlu Anda lakukan sekarang.` };
  if (l.status === 'MENUNGGU_DISPOSISI') return { quiet: true, title: 'Menunggu disposisi pimpinan', desc: 'Surat sudah diteruskan ke pimpinan.' };
  if (l.status === 'DIDISPOSISIKAN') return { quiet: true, title: 'Menunggu penerima disposisi', desc: 'Penerima belum menyatakan sudah menerima disposisi.' };
  return { quiet: true, title: 'Tidak ada yang perlu Anda lakukan sekarang', desc: 'Anda tetap dapat menambah catatan atau dokumen.' };
}

function position(d: LetterInDetail) {
  const l = d.letter;
  if (l.status === 'SELESAI') return 'Selesai';
  if (l.status === 'DIARSIPKAN') return 'Arsip';
  if (l.status === 'DITERIMA' || l.status === 'PERLU_REVISI') return 'Tata Usaha';
  if (l.status === 'MENUNGGU_TINJAUAN') return 'Penaklik';
  if (l.status === 'MENUNGGU_DISPOSISI') return 'Tata Usaha (surat disposisi)';
  return [...new Set(d.dispositions.filter((x) => ['BARU', 'DITERIMA'].includes(x.status)).map((x) => x.ke_nama || x.ke_unit))].join(', ') || '-';
}

function Detail({ d }: { d: LetterInDetail }) {
  const user = useUser();
  const router = useRouter();
  const l = d.letter;
  const can = d.can;
  const [dlg, setDlg] = useState<DialogKey | null>(null);
  const [disp, setDisp] = useState<DispositionView | undefined>();
  const open = (k: DialogKey, x?: DispositionView) => { setDisp(x); setDlg(k); };
  const close = (o: boolean) => { if (!o) setDlg(null); };
  const submit = useAction(() => api.post(`/letters-in/${l.id}/teruskan`), { success: 'Surat sudah diajukan kepada penaklik untuk ditinjau.', keys: KEYS });
  const accept = useAction((id: number) => api.post(`/dispositions/${id}/terima`), { success: 'Disposisi sudah Anda terima.', keys: KEYS });
  const archive = useAction(() => api.post(`/letters-in/${l.id}/arsipkan`), { success: 'Surat sudah disimpan ke arsip.', keys: KEYS });
  const busy = submit.isPending || accept.isPending || archive.isPending;
  const step = nextStep(d, user, { submit: () => submit.mutate(), accept: (id) => accept.mutate(id), archive: () => archive.mutate(), open });
  const myDisp = d.dispositions.filter((x) => d.holds.includes(x.id) && ['BARU', 'DITERIMA'].includes(x.status));
  const fwdTarget = myDisp.find((x) => x.status === 'DITERIMA');
  const leaderWaiting = l.status === 'MENUNGGU_DISPOSISI';
  const title = step.primary?.label;
  const others = [
    can.disposisi && fwdTarget && { label: 'Teruskan Disposisi', desc: 'Teruskan disposisi yang Anda terima ke pejabat atau pegawai lain.', onClick: () => open('forwardDisp', fwdTarget) },
    can.disposisi && !fwdTarget && !leaderWaiting && { label: 'Serahkan Disposisi', desc: 'Kirim arahan kepada unit kerja atau orang tertentu.', onClick: () => open('dispose') },
    can.disposisi && leaderWaiting && { label: 'Unggah Surat Disposisi', desc: 'Unggah pindaian surat disposisi, atau versi revisinya.', onClick: () => open('uploadDisp') },
    can.tinjau && { label: 'Tinjau Surat', desc: 'Setujui atau minta revisi.', onClick: () => open('review') },
    can.ajukan && { label: 'Ajukan untuk Ditinjau', desc: 'Kirim surat ke penaklik.', onClick: () => submit.mutate() },
    can.tugaskan && { label: 'Tugaskan Pegawai', desc: 'Bagikan pekerjaan dengan batas waktu yang jelas.', onClick: () => open('task') },
    can.balas && { label: 'Buat Surat Balasan', desc: 'Susun surat dari template, sudah terisi dari surat ini.', href: `/buat-surat?dari=${l.id}` },
    can.balas && { label: 'Catat Surat Balasan', desc: 'Catat surat balasan yang sudah ditandatangani.', href: `/surat-keluar/baru?dari=${l.id}` },
    can.upload && { label: 'Tambah Dokumen', desc: 'Simpan file pendukung atau hasil pekerjaan.', onClick: () => open('upload') },
    can.konfirmasi && { label: 'Catat Kabar ke Pengirim', desc: 'Catat bahwa pengirim sudah diberi tahu hasilnya.', onClick: () => open('confirm') },
    can.selesaikan && { label: 'Nyatakan Surat Selesai', desc: 'Periksa syarat lalu tutup urusan surat ini.', onClick: () => open('finish') },
    can.arsipkan && { label: 'Simpan ke Arsip', desc: 'Surat selesai disimpan menurut tahun dan bulan.', onClick: () => archive.mutate() },
    can.edit && { label: 'Ubah Data Surat', desc: 'Perbaiki nomor, tanggal, pengirim, atau perihal.', onClick: () => open('edit') },
    can.cetak && { label: 'Cetak Lembar Disposisi', desc: 'Lembar disposisi kertas untuk map surat.', href: `/surat-masuk/${l.id}/cetak` },
    roleCan.manageIn(user) && { label: 'Tanda Terima dan Kode Lacak', desc: 'Bukti terima untuk pengirim beserta QR pelacakan.', href: `/surat-masuk/${l.id}/tanda-terima` },
    { label: 'Lihat Kode QR', desc: 'Kode untuk ditempel di map surat.', onClick: () => open('qr') },
    can.hapus && { label: 'Pindahkan ke Tempat Sampah', desc: 'Surat disembunyikan dan dapat dipulihkan.', onClick: () => open('delete'), danger: true },
    can.lacak && { label: 'Pelacakan oleh Pengirim', desc: 'Kode agar pengirim bisa melihat tahapan surat.', onClick: () => open('track') },
  ].filter((x): x is NonNullable<typeof x> & { label: string; desc: string } => Boolean(x)).filter((x) => x.label !== title);

  const facts: [string, string][] = [
    ['Nomor surat', l.no_surat], ['Tanggal surat', fmtDate(l.tgl_surat)], ['Diterima', fmtDate(l.tgl_diterima)],
    ['Pengirim', [l.asal, l.unit_kerja, l.instansi].filter(Boolean).join(', ')], ['Alamat', l.alamat || '-'], ['Jenis', l.jenis], ['Klasifikasi', l.kode_klasifikasi || '-'], ['Sifat', l.sifat],
    ['Prioritas', l.prioritas], ['Lampiran', l.lampiran || '-'], ['Catatan', l.catatan || '-'], ['Dicatat oleh', l.creator_nama || '-'],
  ];
  return (
    <>
      <PageHeader back={{ href: '/surat-masuk', label: 'Surat Masuk' }} title={l.perihal}
        meta={<><Stamp>{l.no_agenda}</Stamp><StatusIn status={l.status} /><Deadline sla={d.sla} /></>}>
        <OtherActions items={others} />
      </PageHeader>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="flex min-w-0 flex-col gap-6">
          <NextStep step={step} busy={busy} />

          <Section title={`Disposisi (${d.dispositions.length})`} intro="Surat disposisi yang diserahkan kepada pejabat atau koordinator: siapa mengerjakan dan apa yang harus dilakukan." id="disposisi">
            {d.dispositions.length === 0 ? <Empty compact title="Belum ada disposisi" text="Surat disposisi yang diserahkan akan tampil di sini." /> : (
              <ul className="flex flex-col divide-y divide-line overflow-hidden rounded-2xl border border-border bg-card shadow-(--shadow-card)">
                {d.dispositions.map((x) => (
                  <li key={x.id} className="flex flex-col gap-2 px-4 py-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-sm"><strong>{x.dari_nama}</strong> kepada <strong>{x.ke_nama || x.ke_unit}</strong></p>
                      <StatusDisp status={x.status} />
                    </div>
                    <p>&ldquo;{x.instruksi}&rdquo;</p>
                    <div className="flex flex-wrap gap-1.5">{x.tindakan.map((t) => <Badge key={t} tone="accent">{t}</Badge>)}</div>
                    <p className="text-sm text-muted-foreground">Selesai {fmtDate(x.deadline)}. Diberikan {fmtDateTime(x.created_at)}{x.accepted_at ? `, diterima ${fmtDateTime(x.accepted_at)}` : ''}.</p>
                    {x.return_reason && <Alert variant="late">Dikembalikan: {x.return_reason}</Alert>}
                    {d.holds.includes(x.id) && ['BARU', 'DITERIMA'].includes(x.status) && (
                      <div className="no-print flex flex-wrap gap-2">
                        {x.status === 'BARU' && <Button size="sm" disabled={accept.isPending} onClick={() => accept.mutate(x.id)}>Terima disposisi</Button>}
                        <Button size="sm" variant="destructive" onClick={() => open('return', x)}>Kembalikan</Button>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Section>

          <Section title={`Tugas (${d.tasks.length})`} id="tugas"
            action={can.tugaskan ? <Button size="sm" variant="outline" onClick={() => open('task')}>Tugaskan pegawai</Button> : undefined}>
            {d.tasks.length === 0 ? <Empty compact title="Belum ada tugas" text="Penerima disposisi dapat membagi pekerjaan ke pegawai." /> : (
              <ul className="flex flex-col divide-y divide-line overflow-hidden rounded-2xl border border-border bg-card shadow-(--shadow-card)">
                {d.tasks.map((t) => (
                  <li key={t.id} className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
                    <div className="flex min-w-0 flex-col">
                      <Link href={`/tugas/${t.id}`} className="font-semibold text-foreground no-underline hover:underline">{t.judul}</Link>
                      <p className="text-sm text-muted-foreground">{t.pic_nama} · selesai {fmtDate(t.deadline)} · {t.progress}%</p>
                    </div>
                    <StatusTask status={t.status} />
                  </li>
                ))}
              </ul>
            )}
          </Section>

          <Section title={`Dokumen (${d.attachments.length})`} id="dokumen"
            action={can.upload ? <Button size="sm" variant="outline" onClick={() => open('upload')}>Tambah dokumen</Button> : undefined}>
            {user.role === 'viewer' ? <p className="text-sm text-muted-foreground">Peran Pemantau tidak dapat membuka dokumen surat.</p> : <FileList files={d.attachments} />}
          </Section>

          <Section title="Balasan dan kabar ke pengirim" id="balasan">
            <div className="flex flex-col gap-2 rounded-2xl border border-border bg-card shadow-(--shadow-card) px-4 py-3 text-sm">
              {d.outs.length === 0 ? <p className="text-muted-foreground">Belum ada surat balasan.</p> : d.outs.map((o) => (
                <div key={o.id} className="flex flex-wrap items-center gap-2"><Link href={`/surat-keluar/${o.id}`} className="font-semibold">{o.perihal}</Link><StatusOut status={o.status} /><span className="text-muted-foreground">{o.nomor_surat || 'Belum bernomor'}</span></div>
              ))}
              {d.confirmations.length === 0 ? <p className="text-muted-foreground">Pengirim belum dikabari.</p> : d.confirmations.map((c) => (
                <p key={c.id}><strong>{fmtDate(c.tanggal)}</strong>: {c.pihak} dikabari lewat {c.metode.toLowerCase()}. {c.hasil}</p>
              ))}
            </div>
          </Section>

          <Section title="Catatan dan riwayat" intro="Tercatat otomatis, terbaru di atas." id="riwayat">
            <Card><CardContent><Discussion base={`/letters-in/${l.id}`} queryKey={[String(l.id)]} canWrite={can.komentar} /></CardContent></Card>
          </Section>
        </div>

        <aside className="flex flex-col gap-6">
          <Section title="Keadaan" id="keadaan">
            <Card><CardContent className="flex flex-col gap-4">
              <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
                <dt className="text-muted-foreground">Sekarang di</dt><dd className="font-semibold">{position(d)}</dd>
                <dt className="text-muted-foreground">Batas waktu</dt><dd className="font-semibold">{fmtDate(d.deadline)}</dd>
                <dt className="text-muted-foreground">Kemajuan</dt><dd className="font-semibold">{d.percent}%</dd>
              </dl>
              <Steps label="Tahapan surat" items={d.stages} />
            </CardContent></Card>
          </Section>
          <Section title="Data surat" id="data">
            <Card><CardContent>
              <dl className="flex flex-col gap-2 text-sm">
                {facts.map(([k, v]) => <div key={k} className="flex flex-col"><dt className="text-muted-foreground">{k}</dt><dd className="break-words font-medium">{v}</dd></div>)}
              </dl>
            </CardContent></Card>
          </Section>
        </aside>
      </div>

      {/* Dialog dipasang hanya saat dibuka, jadi isiannya selalu mulai dari keadaan bersih. */}
      {dlg === 'dispose' && <DisposeDialog open onOpenChange={close} letter={l} />}
      {dlg === 'forwardDisp' && disp && <DisposeDialog open onOpenChange={close} letter={l} parent={disp} />}
      {dlg === 'return' && disp && <ReturnDialog open onOpenChange={close} disp={disp} />}
      {dlg === 'task' && <TaskDialog open onOpenChange={close} data={d} />}
      {dlg === 'upload' && <UploadDialog open onOpenChange={close} data={d} />}
      {dlg === 'uploadDisp' && <UploadDialog open onOpenChange={close} data={d} initial="DISPOSISI" />}
      {dlg === 'review' && <ReviewDialog open onOpenChange={close} data={d} />}
      {dlg === 'delete' && <DeleteDialog open onOpenChange={close} title="Pindahkan surat ke tempat sampah?" withReason path={`/letters-in/${l.id}`} keys={['letters-in', 'letter', 'dashboard', 'arsip']} success="Surat dipindahkan ke tempat sampah." confirmLabel="Pindahkan ke Tempat Sampah"
        description="Surat hilang dari daftar, arsip, dan pencarian, tetapi dokumen dan riwayatnya tetap utuh. Tata Usaha atau admin dapat memulihkannya dari Tempat Sampah." onDone={() => router.push('/surat-masuk')} />}
      {dlg === 'confirm' && <ConfirmDialog open onOpenChange={close} data={d} />}
      {dlg === 'finish' && <FinishDialog open onOpenChange={close} data={d} />}
      {dlg === 'edit' && <EditDialog open onOpenChange={close} data={d} />}
      {dlg === 'qr' && <QrDialog open onOpenChange={close} id={l.id} />}
      {dlg === 'track' && <TrackDialog open onOpenChange={close} id={l.id} canEdit={can.aturLacak} />}
    </>
  );
}

export function LetterInDetailPage({ id }: { id: string }) {
  const q = useLetterIn(id);
  return (
    <Page wide>
      <Async q={q} isEmpty={() => false} loadingLabel="Membuka surat…">{(d) => <Detail d={d} />}</Async>
    </Page>
  );
}

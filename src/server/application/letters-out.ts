import { conflict, forbidden, invalid } from '@/domain/errors';
import {
  DEFAULT_NUMBERING, formatNomor, letterOutAbilities, canEditOut, isOwnerOut, OUT_DONE, outAgenda, STATUS_OUT,
  type LetterOut, type NumberingConfig, type StatusOut,
} from '@/domain/letter-out';
import { can } from '@/domain/roles';
import { dateStr, int, oneOf, str, today } from '@/domain/validation';
import { auditFor, runBulk, type Ctx, type Deps } from './context';
import { klasifikasiValue, refValue } from './reference';
import { klasifikasiFromNomor } from '@/domain/reference';
import type { IncomingFile, LetterOutFilter, LetterOutRecord, Repos } from './ports';
import { loadLetterIn, loadLetterOut, mentionedUsernames, recomputeStatus, saveAttachment } from './shared';

/**
 * Alur surat keluar: seksi mengunggah dan mencatat surat -> penaklik memeriksa (revisi atau setuju) -> pejabat memeriksa dan
 * memaraf surat fisik, pindaian diunggah (revisi atau setuju) -> surat fisik ke sekretaris pimpinan untuk ditandatangani
 * kepala instansi -> pindaian surat bertanda tangan diunggah, status selesai. Surat lama yang sudah ditandatangani dapat
 * langsung dicatat selesai oleh TU atau admin.
 */
type Body = Record<string, unknown>;

const filterOf = (q: Record<string, string | undefined>): LetterOutFilter => ({
  status: q.status, mine: q.mine === '1', jenis: q.jenis, klasifikasi: q.klasifikasi?.slice(0, 30), antrian: q.antrian, q: q.q?.slice(0, 100),
  from: dateStr(q.from, 'Dari tanggal', { required: false }),
  to: dateStr(q.to, 'Sampai tanggal', { required: false }),
});

const label = <T extends { status: string }>(x: T) => ({ ...x, statusLabel: STATUS_OUT[x.status as StatusOut] ?? x.status });

export async function list(d: Deps, ctx: Ctx, q: Record<string, string | undefined>) {
  const page = await d.uow.read.letterOutQueries.list(ctx.actor, filterOf(q), q);
  return { ...page, items: page.items.map(label) };
}
export async function exportRows(d: Deps, ctx: Ctx, q: Record<string, string | undefined>) {
  const rows = await d.uow.read.letterOutQueries.exportRows(ctx.actor, filterOf(q), q);
  return {
    columns: ['No. Agenda', 'Nomor surat', 'Klasifikasi', 'Tanggal', 'Jenis', 'Tujuan', 'Instansi', 'Unit kerja', 'Perihal', 'Dicatat oleh', 'Status'],
    rows: rows.map((x) => [x.no_agenda, x.nomor_surat, x.kode_klasifikasi, x.tgl_surat, x.jenis, x.tujuan, x.instansi, x.unit_kerja, x.perihal, x.pembuat, STATUS_OUT[x.status as StatusOut] ?? x.status]),
  };
}
export const ids = (d: Deps, ctx: Ctx, q: Record<string, string | undefined>) => d.uow.read.letterOutQueries.ids(ctx.actor, filterOf(q));

/* ---------- Nomor surat ---------- */

/** Nomor otomatis: urutan atomik per tahun dengan pola dari Pengaturan > Nomor surat. */
async function nextNomor(r: Repos, tglSurat: string, kode: string | null) {
  const cfg = (await r.settings.get<NumberingConfig>('penomoran')) || DEFAULT_NUMBERING;
  const inst = (await r.settings.get<Record<string, string>>('instansi')) || {};
  const urut = await r.journal.nextSeq(`NO-${tglSurat.slice(0, 4)}`);
  return formatNomor(cfg, { kode, urut, unit: inst.kode_unit || '', tglSurat });
}

/**
 * Nomor dari formulir: "manual" memakai nomor yang tertulis di surat; "otomatis" mengambil nomor urut berikutnya.
 * Nomor yang sama tidak boleh dipakai dua surat.
 */
async function resolveNomor(r: Repos, b: Body, rec: Pick<LetterOutRecord, 'tgl_surat' | 'kode_klasifikasi'>, exceptId?: number) {
  const mode = oneOf(b.nomor_mode || 'manual', ['manual', 'otomatis', 'nanti'] as const, 'Cara memberi nomor');
  if (mode === 'nanti') return null;
  const nomor = mode === 'otomatis'
    ? await nextNomor(r, rec.tgl_surat, rec.kode_klasifikasi)
    : str(b.nomor_surat, 'Nomor surat', { max: 120 });
  const dup = await r.lettersOut.byNomor(nomor, exceptId);
  if (dup) throw conflict(`Nomor ${nomor} sudah dipakai surat keluar ${dup.no_agenda}`);
  return nomor;
}

async function recordOf(r: Repos, b: Body): Promise<Omit<LetterOutRecord, 'nomor_surat'>> {
  const signer = int(b.penandatangan_id, 'Penandatangan', { required: false });
  if (signer && !(await r.users.isSigner(signer))) throw invalid('Penandatangan tidak valid');
  return {
    perihal: str(b.perihal, 'Perihal', { max: 500 }),
    tujuan: str(b.tujuan, 'Tujuan', { max: 500 }),
    instansi: str(b.instansi, 'Instansi tujuan', { max: 200, required: false }),
    unit_kerja: str(b.unit_kerja, 'Unit kerja tujuan', { max: 200, required: false }),
    kode_klasifikasi: await klasifikasiValue(r, b.kode_klasifikasi),
    tgl_surat: dateStr(b.tgl_surat, 'Tanggal surat'),
    jenis: await refValue(r, 'jenis_surat', b.jenis, 'Jenis surat', 'Surat Dinas'),
    sifat: await refValue(r, 'sifat', b.sifat, 'Sifat surat', 'Biasa'),
    lampiran: str(b.lampiran, 'Lampiran', { max: 200, required: false }),
    catatan: str(b.catatan, 'Catatan', { max: 1000, required: false }),
    penandatangan_id: signer,
  };
}

/** Kode klasifikasi terdaftar yang tertulis di nomor surat (mis. 0779/PK.00.00), bila klasifikasi tidak dipilih. */
const kodeInNomor = async (r: Repos, nomor: string) => klasifikasiFromNomor(nomor, (await r.klasifikasi.options()).map((k) => k.kode));

/* ---------- Catat dan ubah ---------- */

/** Perintah pemeriksaan berikutnya: siapa yang diberi tahu saat surat berpindah tahap. */
const notifyOut = async (r: Repos, ctx: Ctx, lo: Pick<LetterOut, 'id' | 'no_agenda' | 'perihal'>, userIds: number[], judul: string) => {
  await r.journal.notify(userIds, { tipe: 'surat_keluar', judul, isi: `${lo.no_agenda}: ${lo.perihal}`, link: `/surat-keluar/${lo.id}` }, ctx.actor.id);
};
/** Pejabat di unit pembuat surat (atau semua anggota unit), ditambah pimpinan bila unit tidak punya pejabat. */
const pejabatOf = async (r: Repos, creatorId: number) => {
  const unit = await r.users.unitId(creatorId);
  const heads = unit ? await r.users.unitRecipients(unit) : [];
  return heads.length ? heads : r.users.activeIdsByPermission(['keluar.paraf']);
};

/**
 * Catat surat keluar. `files`: draf dari seksi (kategori DRAF). TU atau admin yang mencatat surat lama yang sudah
 * ditandatangani memakai `sudah_ttd`: file diperlakukan sebagai pindaian surat bertanda tangan dan statusnya langsung selesai.
 */
export async function create(d: Deps, ctx: Ctx, b: Body, files: IncomingFile[] = []) {
  if (!can.writeOut(ctx.actor)) throw forbidden('Peran Anda tidak dapat mencatat surat keluar');
  const sudahTtd = b.sudah_ttd === true || b.sudah_ttd === 'true';
  if (sudahTtd && !can.ttd(ctx.actor)) throw forbidden('Hanya Tata Usaha atau admin yang dapat mencatat surat yang sudah ditandatangani');
  if (sudahTtd && files.length === 0) throw invalid('Unggah pindaian surat yang sudah ditandatangani');
  for (const f of files) d.files.validate(f);
  return d.uow.run(async (r) => {
    const letterInId = int(b.letter_in_id, 'Surat masuk', { required: false });
    if (letterInId) await loadLetterIn(r, ctx.actor, letterInId);
    const rec = await recordOf(r, b);
    const nomor = await resolveNomor(r, b, rec);
    if (sudahTtd && !nomor) throw invalid('Surat yang sudah ditandatangani harus punya nomor surat');
    if (!rec.kode_klasifikasi && nomor) rec.kode_klasifikasi = await kodeInNomor(r, nomor);
    const year = rec.tgl_surat.slice(0, 4);
    const no_agenda = outAgenda(year, await r.journal.nextSeq(`SK-${year}`));
    const lo = await r.lettersOut.insert({ ...rec, nomor_surat: nomor, no_agenda, letterInId, createdBy: ctx.actor.id });
    for (const f of files) await saveAttachment(d, r, { file: f, kategori: sudahTtd ? 'TTD' : 'DRAF', letterOutId: lo.id, userId: ctx.actor.id });
    if (sudahTtd) await r.lettersOut.setStatus(lo.id, 'SELESAI');
    await r.journal.event({
      letterInId, letterOutId: lo.id, userId: ctx.actor.id, tipe: 'surat_keluar',
      teks: sudahTtd
        ? `Surat keluar yang sudah ditandatangani dicatat (${no_agenda}, nomor ${nomor})`
        : `Surat keluar diunggah dan dicatat (${no_agenda}${nomor ? `, nomor ${nomor}` : ''})${files.length ? ` dengan ${files.length} berkas draf` : ''}. Menunggu pemeriksaan penaklik`,
    });
    if (!sudahTtd) await notifyOut(r, ctx, { id: lo.id, no_agenda, perihal: rec.perihal }, await r.users.activeIdsByPermission(['surat.tinjau']), 'Surat keluar menunggu pemeriksaan Anda');
    if (letterInId) await recomputeStatus(r, letterInId);
    await auditFor(r, ctx, 'SURAT_KELUAR_DICATAT', 'letter_out', lo.id, { no_agenda, nomor, letter_in: letterInId, berkas: files.length, sudah_ttd: sudahTtd });
    return { id: lo.id, no_agenda, nomor_surat: nomor };
  });
}

/**
 * Ubah data surat. Pembuat memperbaiki data dan mengunggah draf revisi (`files`) lalu mengajukan kembali (`ajukan`) ke
 * pemeriksa yang meminta revisi. Pada tahap tanda tangan, sekretaris atau TU hanya melengkapi nomor dan tanggal.
 */
export async function update(d: Deps, ctx: Ctx, id: number, b: Body, files: IncomingFile[] = []) {
  for (const f of files) d.files.validate(f);
  await d.uow.run(async (r) => {
    await loadLetterOut(r, ctx.actor, id);
    const lo = (await r.lettersOut.lock(id))!;
    if (!canEditOut(ctx.actor, lo)) throw forbidden('Surat tidak dapat diubah pada status ini');
    const rec = await recordOf(r, b);
    // Nomor yang sudah ada hanya diganti bila diminta; surat tanpa nomor dapat diberi nomor di sini.
    const nomor = b.nomor_mode === 'tetap' && lo.nomor_surat ? lo.nomor_surat : await resolveNomor(r, b, rec, id);
    if (!rec.kode_klasifikasi && nomor) rec.kode_klasifikasi = await kodeInNomor(r, nomor);
    await r.lettersOut.updateRecord(id, { ...rec, nomor_surat: nomor });
    for (const f of files) {
      const a = await saveAttachment(d, r, { file: f, kategori: 'DRAF', letterOutId: id, userId: ctx.actor.id });
      await r.journal.event({ letterInId: lo.letter_in_id, letterOutId: id, userId: ctx.actor.id, tipe: 'dokumen', teks: `Draf revisi diunggah: ${a.nama} (versi ${a.versi})` });
    }
    await r.journal.event({ letterInId: lo.letter_in_id, letterOutId: id, userId: ctx.actor.id, tipe: 'surat_keluar', teks: `Data surat diperbarui${nomor && nomor !== lo.nomor_surat ? `, nomor ${nomor}` : ''}` });
    const ajukan = (b.ajukan === true || b.ajukan === 'true') && letterOutAbilities(ctx.actor, lo).ajukan;
    if (ajukan) {
      const toPenaklik = lo.status === 'REVISI_PENAKLIK';
      await r.lettersOut.setStatus(id, toPenaklik ? 'DICATAT' : 'PEMERIKSAAN_PEJABAT');
      await r.journal.event({ letterInId: lo.letter_in_id, letterOutId: id, userId: ctx.actor.id, tipe: 'diajukan', teks: `Revisi diajukan kembali kepada ${toPenaklik ? 'penaklik' : 'pejabat'}` });
      await notifyOut(r, ctx, lo, toPenaklik ? await r.users.activeIdsByPermission(['surat.tinjau']) : await pejabatOf(r, lo.created_by), 'Revisi surat keluar menunggu pemeriksaan Anda');
    }
    await auditFor(r, ctx, 'SURAT_KELUAR_DIUBAH', 'letter_out', id, { nomor, berkas: files.length, ajukan });
  });
}

/* ---------- Detail ---------- */

export async function detail(d: Deps, ctx: Ctx, id: number) {
  const r = d.uow.read;
  const lo = await loadLetterOut(r, ctx.actor, id);
  const hideFiles = !can.openFiles(ctx.actor) && !OUT_DONE.includes(lo.status);
  const [creator, signer, approvals, attachments, asal] = await Promise.all([
    r.users.name(lo.created_by),
    lo.penandatangan_id ? r.users.signer(lo.penandatangan_id) : Promise.resolve(null),
    r.lettersOut.approvals(id),
    hideFiles ? Promise.resolve([]) : r.attachments.forLetterOut(id),
    lo.letter_in_id ? r.lettersIn.summary(lo.letter_in_id) : Promise.resolve(null),
  ]);
  return {
    letter: { ...lo, statusLabel: STATUS_OUT[lo.status] ?? lo.status, pembuat: creator },
    signer: signer && { id: lo.penandatangan_id, nama: signer.nama, jabatan: signer.jabatan },
    // Riwayat persetujuan dari versi lama aplikasi (sebelum surat keluar menjadi pencatatan); kosong untuk surat baru.
    approvals, attachments, asal, can: letterOutAbilities(ctx.actor, lo),
    signed: (attachments as unknown as { kategori: string }[]).some((a) => a.kategori === 'TTD'),
  };
}

export async function timeline(d: Deps, ctx: Ctx, id: number) {
  await loadLetterOut(d.uow.read, ctx.actor, id);
  return d.uow.read.lettersOut.timeline(id);
}

/* ---------- Berkas, pengiriman, pembatalan ---------- */

async function lockOut(r: Repos, ctx: Ctx, id: number) {
  await loadLetterOut(r, ctx.actor, id);
  return (await r.lettersOut.lock(id))!;
}

const DOC_KINDS = ['DRAF', 'PARAF', 'TTD', 'PENDUKUNG'] as const;
const DOC_LABEL = { DRAF: 'Draf surat', PARAF: 'Pindaian surat berparaf', TTD: 'Pindaian surat bertanda tangan', PENDUKUNG: 'Dokumen pendukung' } as const;

/** Unggah dokumen. Jenis yang boleh diunggah bergantung pada tahap dan peran: draf, pindaian paraf, pindaian tanda tangan, atau pendukung. */
export async function uploadDocuments(d: Deps, ctx: Ctx, id: number, files: IncomingFile[], kategoriRaw: unknown) {
  const kategori = oneOf(kategoriRaw || 'PENDUKUNG', DOC_KINDS, 'Jenis dokumen');
  if (!files.length) throw invalid('Pilih file yang akan diunggah');
  for (const f of files) d.files.validate(f);
  await d.uow.run(async (r) => {
    const lo = await lockOut(r, ctx, id);
    const ab = letterOutAbilities(ctx.actor, lo);
    if (!ab.unggah || !ab.kategori.includes(kategori)) throw forbidden(`Anda tidak dapat mengunggah ${DOC_LABEL[kategori].toLowerCase()} pada tahap ini`);
    for (const f of files) {
      const a = await saveAttachment(d, r, { file: f, kategori, letterOutId: id, userId: ctx.actor.id });
      await r.journal.event({ letterInId: lo.letter_in_id, letterOutId: id, userId: ctx.actor.id, tipe: 'dokumen', teks: `${DOC_LABEL[kategori]} diunggah: ${a.nama} (versi ${a.versi})` });
    }
    await auditFor(r, ctx, 'DOKUMEN_DIUNGGAH', 'letter_out', id, { kategori, berkas: files.map((f) => f.name) });
  });
}

/** Penaklik memeriksa surat dari seksi: setuju (lanjut ke pejabat) atau minta revisi. */
export async function inspect(d: Deps, ctx: Ctx, id: number, b: Body) {
  const aksi = oneOf(b.aksi, ['setuju', 'revisi'] as const, 'Keputusan');
  const catatan = aksi === 'revisi' ? str(b.catatan, 'Catatan revisi', { max: 1000 }) : str(b.catatan, 'Catatan', { max: 1000, required: false });
  await d.uow.run(async (r) => {
    const lo = await lockOut(r, ctx, id);
    if (!letterOutAbilities(ctx.actor, lo).periksa) throw forbidden(lo.status === 'DICATAT' ? 'Hanya penaklik yang dapat memeriksa surat keluar' : 'Surat ini tidak sedang menunggu pemeriksaan penaklik');
    if (aksi === 'setuju') {
      if ((await r.attachments.countKategori('keluar', id, 'DRAF')) === 0) throw invalid('Draf surat belum diunggah. Minta seksi mengunggahnya, atau minta revisi');
      await r.lettersOut.setStatus(id, 'PEMERIKSAAN_PEJABAT');
      await r.lettersOut.addApproval(id, ctx.actor.id, 'PENAKLIK_SETUJU', catatan);
      await r.journal.event({ letterInId: lo.letter_in_id, letterOutId: id, userId: ctx.actor.id, tipe: 'periksa', teks: `Disetujui penaklik${catatan ? `: ${catatan}` : ''}. Menunggu pemeriksaan dan paraf pejabat` });
      await notifyOut(r, ctx, lo, await pejabatOf(r, lo.created_by), 'Surat keluar menunggu pemeriksaan dan paraf Anda');
    } else {
      await r.lettersOut.setStatus(id, 'REVISI_PENAKLIK');
      await r.lettersOut.addApproval(id, ctx.actor.id, 'PENAKLIK_REVISI', catatan);
      await r.journal.event({ letterInId: lo.letter_in_id, letterOutId: id, userId: ctx.actor.id, tipe: 'periksa', teks: `Penaklik meminta revisi: ${catatan}` });
      await notifyOut(r, ctx, lo, [lo.created_by], 'Surat keluar perlu direvisi');
    }
    await auditFor(r, ctx, aksi === 'setuju' ? 'SURAT_KELUAR_DISETUJUI_PENAKLIK' : 'SURAT_KELUAR_REVISI_PENAKLIK', 'letter_out', id, { catatan });
  });
}

/**
 * Pejabat memeriksa surat dan memaraf surat fisik. Setuju: pindaian surat berparaf (`files`) diunggah, lalu surat fisik
 * diserahkan ke sekretaris pimpinan. Revisi: dikembalikan kepada pembuat dengan catatan.
 */
export async function initial(d: Deps, ctx: Ctx, id: number, b: Body, files: IncomingFile[] = []) {
  const aksi = oneOf(b.aksi, ['setuju', 'revisi'] as const, 'Keputusan');
  const catatan = aksi === 'revisi' ? str(b.catatan, 'Catatan revisi', { max: 1000 }) : str(b.catatan, 'Catatan', { max: 1000, required: false });
  for (const f of files) d.files.validate(f);
  await d.uow.run(async (r) => {
    const lo = await lockOut(r, ctx, id);
    if (!letterOutAbilities(ctx.actor, lo).paraf) throw forbidden(lo.status === 'PEMERIKSAAN_PEJABAT' ? 'Hanya pejabat atau pimpinan yang dapat memaraf surat' : 'Surat ini tidak sedang menunggu pemeriksaan pejabat');
    if (aksi === 'setuju') {
      for (const f of files) await saveAttachment(d, r, { file: f, kategori: 'PARAF', letterOutId: id, userId: ctx.actor.id });
      if ((await r.attachments.countKategori('keluar', id, 'PARAF')) === 0) throw invalid('Unggah pindaian surat yang sudah diparaf');
      await r.lettersOut.setStatus(id, 'MENUNGGU_TTD');
      await r.lettersOut.addApproval(id, ctx.actor.id, 'PARAF', catatan);
      await r.journal.event({ letterInId: lo.letter_in_id, letterOutId: id, userId: ctx.actor.id, tipe: 'periksa', teks: `Surat diparaf pejabat${catatan ? `: ${catatan}` : ''}. Surat fisik diserahkan kepada sekretaris pimpinan untuk ditandatangani` });
      await notifyOut(r, ctx, lo, [...(await r.users.activeIdsByPermission(['keluar.ttd'])), lo.created_by], 'Surat keluar siap ditandatangani kepala instansi');
    } else {
      await r.lettersOut.setStatus(id, 'REVISI_PEJABAT');
      await r.lettersOut.addApproval(id, ctx.actor.id, 'PEJABAT_REVISI', catatan);
      await r.journal.event({ letterInId: lo.letter_in_id, letterOutId: id, userId: ctx.actor.id, tipe: 'periksa', teks: `Pejabat meminta revisi: ${catatan}` });
      await notifyOut(r, ctx, lo, [lo.created_by], 'Surat keluar perlu direvisi');
    }
    await auditFor(r, ctx, aksi === 'setuju' ? 'SURAT_KELUAR_DIPARAF' : 'SURAT_KELUAR_REVISI_PEJABAT', 'letter_out', id, { catatan, berkas: files.length });
  });
}

/**
 * Sekretaris pimpinan (atau TU) menyatakan surat selesai setelah kepala instansi menandatangani: pindaian surat bertanda
 * tangan diunggah (`files`), nomor surat diisi bila belum ada.
 */
export async function complete(d: Deps, ctx: Ctx, id: number, b: Body, files: IncomingFile[] = []) {
  for (const f of files) d.files.validate(f);
  await d.uow.run(async (r) => {
    const lo = await lockOut(r, ctx, id);
    if (!letterOutAbilities(ctx.actor, lo).ttd) throw forbidden(lo.status === 'MENUNGGU_TTD' ? 'Hanya sekretaris pimpinan atau Tata Usaha yang dapat menyelesaikan surat ini' : 'Surat ini tidak sedang menunggu tanda tangan');
    let nomor = lo.nomor_surat;
    if (!nomor) {
      const rec = { tgl_surat: lo.tgl_surat, kode_klasifikasi: lo.kode_klasifikasi };
      nomor = await resolveNomor(r, { ...b, nomor_mode: b.nomor_mode === 'otomatis' ? 'otomatis' : 'manual' }, rec, id);
      if (!nomor) throw invalid('Isi nomor surat');
      await r.lettersOut.setNomor(id, nomor);
      if (!lo.kode_klasifikasi) {
        const kode = await kodeInNomor(r, nomor);
        if (kode) await r.lettersOut.updateRecord(id, { ...lo, kode_klasifikasi: kode, nomor_surat: nomor, instansi: lo.instansi, unit_kerja: lo.unit_kerja });
      }
    }
    for (const f of files) await saveAttachment(d, r, { file: f, kategori: 'TTD', letterOutId: id, userId: ctx.actor.id });
    if ((await r.lettersOut.signedCount(id)) === 0) throw invalid('Unggah pindaian surat yang sudah ditandatangani');
    await r.lettersOut.setStatus(id, 'SELESAI');
    await r.lettersOut.addApproval(id, ctx.actor.id, 'SELESAI', null);
    await r.journal.event({ letterInId: lo.letter_in_id, letterOutId: id, userId: ctx.actor.id, tipe: 'selesai', teks: `Surat sudah ditandatangani kepala instansi (nomor ${nomor}). Selesai` });
    await notifyOut(r, ctx, lo, [lo.created_by], 'Surat keluar selesai ditandatangani');
    if (lo.letter_in_id) await recomputeStatus(r, lo.letter_in_id);
    await auditFor(r, ctx, 'SURAT_KELUAR_SELESAI', 'letter_out', id, { nomor });
  });
}

/** Catat pengiriman ke tujuan. Syarat: surat sudah selesai (bernomor dan bertanda tangan). */
async function sendOne(d: Deps, ctx: Ctx, id: number, b: Body) {
  const r0 = d.uow.read;
  const metode = await refValue(r0, 'metode_kirim', b.metode, 'Cara pengiriman');
  const tanggal = dateStr(b.tanggal || today(), 'Tanggal kirim');
  const catatan = str(b.catatan, 'Catatan', { max: 500, required: false });
  await d.uow.run(async (r) => {
    const lo = await lockOut(r, ctx, id);
    if (lo.status !== 'SELESAI') throw conflict(lo.status === 'DIKIRIM' ? 'Pengiriman surat ini sudah dicatat' : lo.status === 'DIBATALKAN' ? 'Surat sudah dibatalkan' : 'Surat belum selesai ditandatangani');
    if (!isOwnerOut(ctx.actor, lo)) throw forbidden();
    if (!lo.nomor_surat) throw invalid('Beri nomor surat dahulu sebelum mencatat pengiriman');
    await r.lettersOut.markSent(id, metode, tanggal);
    await r.journal.event({ letterInId: lo.letter_in_id, letterOutId: id, userId: ctx.actor.id, tipe: 'kirim', teks: `Surat dikirim melalui ${metode.toLowerCase()} kepada ${lo.tujuan}${catatan ? `. ${catatan}` : ''}` });
    if (lo.letter_in_id) await recomputeStatus(r, lo.letter_in_id);
    await auditFor(r, ctx, 'SURAT_KELUAR_DIKIRIM', 'letter_out', id, { metode, tanggal });
  });
}
export const send = sendOne;
export const sendMany = (d: Deps, ctx: Ctx, b: Body) => runBulk(b.ids, (id) => sendOne(d, ctx, id, b));

export async function cancel(d: Deps, ctx: Ctx, id: number, b: Body) {
  const alasan = str(b.alasan, 'Alasan pembatalan', { max: 500 });
  await d.uow.run(async (r) => {
    const lo = await lockOut(r, ctx, id);
    if (!letterOutAbilities(ctx.actor, lo).batal) throw conflict('Surat yang sudah selesai ditandatangani atau dibatalkan tidak dapat dibatalkan');
    await r.lettersOut.cancel(id, alasan);
    await r.journal.event({ letterInId: lo.letter_in_id, letterOutId: id, userId: ctx.actor.id, tipe: 'surat_keluar', teks: `Surat dibatalkan: ${alasan}` });
    if (lo.letter_in_id) await recomputeStatus(r, lo.letter_in_id);
    await auditFor(r, ctx, 'SURAT_KELUAR_DIBATALKAN', 'letter_out', id, { alasan });
  });
}

export async function comment(d: Deps, ctx: Ctx, id: number, b: Body) {
  const teks = str(b.teks, 'Komentar', { max: 2000 });
  if (!can.work(ctx.actor)) throw forbidden();
  await d.uow.run(async (r) => {
    const lo: LetterOut = await loadLetterOut(r, ctx.actor, id);
    await r.journal.event({ letterInId: lo.letter_in_id, letterOutId: id, userId: ctx.actor.id, tipe: 'komentar', teks });
    const names = mentionedUsernames(teks);
    for (const u of names.length ? await r.users.byUsernames(names) : []) {
      if (await r.lettersOut.isVisibleTo(u, id)) {
        await r.journal.notify([u.id], { tipe: 'komentar', judul: `${ctx.actor.nama} menyebut Anda`, isi: teks.slice(0, 140), link: `/surat-keluar/${id}` }, ctx.actor.id);
      }
    }
    await auditFor(r, ctx, 'KOMENTAR', 'letter_out', id, { panjang: teks.length });
  });
}

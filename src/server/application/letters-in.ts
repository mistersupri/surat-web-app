import { conflict, forbidden, invalid, notFound } from '@/domain/errors';
import {
  agendaNumbers, completionChecks, effectiveDeadline, holdsDisposition, indicatorFor, isFinished, KATEGORI_IN, letterInAbilities,
  PRA_DISPOSISI, PRIORITAS, PRIORITAS_DISPOSISI, STATUS_IN, stagesFor,
} from '@/domain/letter-in';
import { can, is, type Actor } from '@/domain/roles';
import { DEFAULT_SLA, slaDue, type SlaConfig } from '@/domain/sla';
import { formatTrackCode, newTrackCode, TRACK_EXPIRY_DAYS } from '@/domain/tracking';
import { dateStr, int, oneOf, str, today } from '@/domain/validation';
import { auditFor, runBulk, runRows, type Ctx, type Deps } from './context';
import { klasifikasiValue, refValue } from './reference';
import type { IncomingFile, LetterInFilter, Repos } from './ports';
import { loadLetterIn, mentionedUsernames, recomputeStatus, saveAttachment } from './shared';

type Body = Record<string, unknown>;

const slaConfig = async (r: Repos) => (await r.settings.get<SlaConfig>('sla')) || DEFAULT_SLA;

/* ---------- Daftar ---------- */

export function parseLetterInFilter(q: Record<string, string | undefined>): LetterInFilter {
  return {
    status: q.status, sifat: q.sifat, prioritas: q.prioritas, jenis: q.jenis, klasifikasi: q.klasifikasi?.slice(0, 30), q: q.q?.slice(0, 100),
    from: dateStr(q.from, 'Dari tanggal', { required: false }),
    to: dateStr(q.to, 'Sampai tanggal', { required: false }),
    unit: int(q.unit, 'Unit', { required: false }),
    pic: int(q.pic, 'PIC', { required: false }),
    antrian: q.antrian,
  };
}

const decorate = <T extends { status: string; sla_due: string | null; deadlines?: (string | null)[] | null }>(l: T) => {
  const deadline = effectiveDeadline(l, l.deadlines || []);
  const { deadlines: _drop, ...rest } = l;
  return { ...rest, statusLabel: STATUS_IN[l.status as keyof typeof STATUS_IN], deadline, sla: indicatorFor(l as never, deadline) };
};

export async function list(d: Deps, ctx: Ctx, q: Record<string, string | undefined>) {
  const page = await d.uow.read.lettersInQueries.list(ctx.actor, parseLetterInFilter(q), q);
  return { ...page, items: page.items.map(decorate) };
}

export async function exportRows(d: Deps, ctx: Ctx, q: Record<string, string | undefined>) {
  const rows = (await d.uow.read.lettersInQueries.exportRows(ctx.actor, parseLetterInFilter(q), q)).map(decorate);
  return {
    columns: ['No. Agenda', 'No. Surat', 'Klasifikasi', 'Tanggal surat', 'Tanggal diterima', 'Asal', 'Instansi', 'Unit kerja', 'Perihal', 'Jenis', 'Sifat', 'Prioritas', 'Status', 'Posisi', 'Tenggat'],
    rows: rows.map((l) => [l.no_agenda, l.no_surat, l.kode_klasifikasi, l.tgl_surat, l.tgl_diterima, l.asal, l.instansi, l.unit_kerja, l.perihal, l.jenis, l.sifat, l.prioritas, l.statusLabel, l.pic, l.deadline]),
  };
}

export const ids = (d: Deps, ctx: Ctx, q: Record<string, string | undefined>) => d.uow.read.lettersInQueries.ids(ctx.actor, parseLetterInFilter(q));

/* ---------- Catat surat masuk ---------- */

function letterBody(b: Body, { creating }: { creating: boolean }) {
  return {
    no_surat: str(b.no_surat, 'Nomor surat', { max: 120 }),
    tgl_surat: dateStr(b.tgl_surat, 'Tanggal surat'),
    asal: str(b.asal, 'Asal surat', { max: 200 }),
    instansi: str(b.instansi, 'Instansi', { max: 200, required: false }),
    unit_kerja: str(b.unit_kerja, 'Unit kerja pengirim', { max: 200, required: false }),
    alamat: str(b.alamat, 'Alamat pengirim', { max: 400, required: false }),
    perihal: str(b.perihal, 'Perihal', { max: 500 }),
    prioritas: oneOf(b.prioritas || (creating ? 'Normal' : ''), PRIORITAS, 'Prioritas'),
    lampiran: str(b.lampiran, 'Lampiran', { max: 200, required: false }),
    catatan: str(b.catatan, creating ? 'Catatan penerimaan' : 'Catatan', { max: 1000, required: false }),
  };
}

export async function create(d: Deps, ctx: Ctx, b: Body, files: IncomingFile[]) {
  if (!can.manageIn(ctx.actor)) throw forbidden();
  const data = {
    ...letterBody(b, { creating: true }),
    sifat: await refValue(d.uow.read, 'sifat', b.sifat, 'Sifat surat', 'Biasa'),
    tgl_diterima: dateStr(b.tgl_diterima, 'Tanggal diterima'),
    jenis: await refValue(d.uow.read, 'jenis_surat', str(b.jenis, 'Jenis surat', { max: 60, required: false }), 'Jenis surat', 'Surat Dinas'),
    kode_klasifikasi: await klasifikasiValue(d.uow.read, b.kode_klasifikasi),
  };
  if (data.tgl_diterima < data.tgl_surat) throw invalid('Tanggal diterima tidak boleh sebelum tanggal surat');
  for (const f of files) d.files.validate(f);
  return d.uow.run(async (r) => {
    const year = data.tgl_diterima.slice(0, 4);
    const nums = agendaNumbers(year, await r.journal.nextSeq(`SM-${year}`));
    const li = await r.lettersIn.insert({
      ...data, ...nums,
      sla_due: slaDue(await slaConfig(r), data.prioritas, data.tgl_diterima),
      qr_token: d.tokens.create(12),
      created_by: ctx.actor.id,
      track_code: newTrackCode(),
      track_enabled: data.sifat !== 'Rahasia',
    });
    for (const f of files) await saveAttachment(d, r, { file: f, kategori: 'SURAT', letterInId: li.id, userId: ctx.actor.id });
    await r.journal.event({ letterInId: li.id, userId: ctx.actor.id, tipe: 'diterima', teks: `Surat diterima dan dicatat dengan nomor agenda ${nums.no_agenda}` });
    await auditFor(r, ctx, 'SURAT_MASUK_DIBUAT', 'letter_in', li.id, { no_agenda: nums.no_agenda, perihal: data.perihal, berkas: files.length });
    return li;
  });
}

/**
 * Impor surat masuk dari Excel. Setiap baris dicatat seperti input biasa (nomor agenda, batas waktu, kode lacak),
 * baris yang gagal dilaporkan tanpa membatalkan yang lain.
 */
export function importRows(d: Deps, ctx: Ctx, rows: Record<string, string>[]) {
  if (!can.manageIn(ctx.actor)) throw forbidden();
  return runRows(rows, (x) => create(d, ctx, {
    no_surat: x.nomor_surat || x.no_surat, tgl_surat: x.tanggal_surat, tgl_diterima: x.tanggal_diterima || today(),
    asal: x.pengirim || x.asal, instansi: x.instansi, unit_kerja: x.unit_kerja, kode_klasifikasi: x.klasifikasi || x.kode_klasifikasi, alamat: x.alamat, perihal: x.perihal, jenis: x.jenis_surat || x.jenis,
    sifat: x.sifat, prioritas: x.prioritas, lampiran: x.lampiran, catatan: x.catatan,
  }, []));
}

/**
 * Ubah data surat. Saat penaklik meminta revisi, TU memperbaiki data di sini dan mengunggah berkas revisinya
 * (`files`), lalu mengajukannya kembali (`ajukan`) agar ditinjau ulang.
 */
export async function update(d: Deps, ctx: Ctx, id: number, b: Body, files: IncomingFile[] = []) {
  if (!can.manageIn(ctx.actor)) throw forbidden();
  for (const f of files) d.files.validate(f);
  await d.uow.run(async (r) => {
    const li = await loadLetterIn(r, ctx.actor, id);
    if (!['DITERIMA', 'PERLU_REVISI', 'MENUNGGU_DISPOSISI'].includes(li.status)) throw conflict('Data surat tidak dapat diubah saat sedang ditinjau atau setelah didisposisikan');
    const data = {
      ...letterBody(b, { creating: false }),
      sifat: await refValue(r, 'sifat', b.sifat, 'Sifat surat'),
      jenis: await refValue(r, 'jenis_surat', str(b.jenis, 'Jenis surat', { max: 60, required: false }), 'Jenis surat', li.jenis),
      kode_klasifikasi: await klasifikasiValue(r, b.kode_klasifikasi),
    };
    await r.lettersIn.updateMeta(id, { ...data, sla_due: slaDue(await slaConfig(r), data.prioritas, li.tgl_diterima) });
    for (const f of files) {
      const a = await saveAttachment(d, r, { file: f, kategori: 'SURAT', letterInId: id, userId: ctx.actor.id });
      await r.journal.event({ letterInId: id, userId: ctx.actor.id, tipe: 'dokumen', teks: `Berkas surat diunggah: ${a.nama} (versi ${a.versi})`, meta: { attachment_id: a.id, kategori: 'SURAT' } });
    }
    await r.journal.event({ letterInId: id, userId: ctx.actor.id, tipe: 'ubah', teks: li.status === 'PERLU_REVISI' ? `Surat direvisi${files.length ? ` dan ${files.length} berkas revisi diunggah` : ''}` : 'Data surat diperbarui' });
    await auditFor(r, ctx, 'SURAT_MASUK_DIUBAH', 'letter_in', id, { ...data, berkas: files.length });
    if (b.ajukan === true || b.ajukan === 'true') await submitInTx(r, ctx, li.id);
  });
}

/* ---------- Detail ---------- */

export async function detail(d: Deps, ctx: Ctx, id: number) {
  const r = d.uow.read;
  const li = await loadLetterIn(r, ctx.actor, id);
  const [dispositions, tasks, attachments, confirmations, outs, creator, counts, facts] = await Promise.all([
    r.dispositions.forLetter(id),
    r.tasks.forLetter(id),
    is(ctx.actor, 'viewer') ? Promise.resolve([]) : r.attachments.forLetterIn(id),
    r.confirmations.forLetter(id),
    r.lettersOut.forLetterIn(id),
    r.users.name(li.created_by),
    r.lettersIn.stageCounts(id),
    r.lettersIn.completionFacts(id),
  ]);
  const { stages, percent } = stagesFor(li, counts);
  const syarat = completionChecks(facts.tasks, facts.outs, facts.confirmations);
  const deadline = effectiveDeadline(li, dispositions.filter((x) => ['BARU', 'DITERIMA'].includes(x.status)).map((x) => x.deadline));
  const holds = dispositions.filter((x) => holdsDisposition(ctx.actor, x));
  const { track_code: _t, qr_token: _q, ...letter } = li;
  // Catatan penaklik yang terakhir, agar TU langsung melihat apa yang harus diperbaiki.
  const revisi = li.status === 'PERLU_REVISI'
    ? ((await r.lettersIn.timeline(id)) as unknown as { tipe: string; teks: string }[]).reverse().find((e) => e.tipe === 'tinjau' && e.teks.startsWith('Penaklik meminta revisi'))?.teks.replace('Penaklik meminta revisi: ', '') ?? null
    : null;
  return {
    letter: { ...letter, creator_nama: creator, statusLabel: STATUS_IN[li.status], catatan_revisi: revisi },
    dispositions, tasks, attachments, confirmations, outs, stages, percent, syarat,
    deadline, sla: indicatorFor(li, deadline), can: letterInAbilities(ctx.actor, li, holds, tasks),
    holds: holds.map((x) => x.id),
  };
}

export async function timeline(d: Deps, ctx: Ctx, id: number) {
  await loadLetterIn(d.uow.read, ctx.actor, id);
  return d.uow.read.lettersIn.timeline(id);
}

const statusUrl = (ctx: Ctx, token: string) => `${ctx.baseUrl}/s/${token}`;

export async function qr(d: Deps, ctx: Ctx, id: number) {
  const li = await loadLetterIn(d.uow.read, ctx.actor, id);
  const url = statusUrl(ctx, li.qr_token);
  return { url, dataUrl: await d.qr.toDataUrl(url, 240) };
}

/**
 * Tujuan kode QR untuk siapa saja yang memindainya. Pegawai yang sudah masuk dan berhak: langsung ke surat.
 * Pengunjung lain tidak diminta masuk atau membuat akun: bila pelacakan aktif, diarahkan ke halaman lacak umum
 * (tahapan saja, tanpa isi surat); selain itu hanya diberi tahu bahwa suratnya tercatat.
 */
export async function qrLanding(d: Deps, actor: Actor | null, token: string): Promise<{ to: string } | { tercatat: boolean }> {
  const row = await d.uow.read.lettersIn.trackByQrToken(token.slice(0, 64));
  if (!row) return { tercatat: false };
  if (actor && await d.uow.read.lettersIn.findVisible(actor, row.id)) return { to: `/surat-masuk/${row.id}` };
  const expired = row.selesai_at && Date.now() - new Date(row.selesai_at).getTime() > TRACK_EXPIRY_DAYS * 86_400_000;
  if (row.track_enabled && !expired) return { to: `/lacak/${row.track_code}` };
  return { tercatat: true };
}

/* ---------- Ajukan, tinjau (penaklik), dan revisi ---------- */

/** TU mengajukan surat (baru, atau sesudah direvisi) agar ditinjau penaklik. */
async function submitInTx(r: Repos, ctx: Ctx, id: number) {
  const li = await loadLetterIn(r, ctx.actor, id);
  if (!['DITERIMA', 'PERLU_REVISI'].includes(li.status)) throw conflict('Surat sudah diajukan untuk ditinjau');
  const ulang = li.status === 'PERLU_REVISI';
  await r.lettersIn.setStatus(id, 'MENUNGGU_TINJAUAN');
  await r.journal.event({ letterInId: id, userId: ctx.actor.id, tipe: 'diajukan', teks: ulang ? 'Revisi surat diajukan kembali kepada penaklik' : 'Surat diajukan kepada penaklik untuk ditinjau' });
  await r.journal.notify(await r.users.activeIdsByRole(['penaklik']), { tipe: 'tinjauan', judul: ulang ? 'Revisi surat menunggu tinjauan Anda' : 'Surat menunggu tinjauan Anda', isi: `${li.no_agenda}: ${li.perihal}`, link: `/surat-masuk/${id}` }, ctx.actor.id);
  await auditFor(r, ctx, 'SURAT_DIAJUKAN', 'letter_in', id, { ulang });
}

async function submitOne(d: Deps, ctx: Ctx, id: number) {
  if (!can.manageIn(ctx.actor)) throw forbidden();
  await d.uow.run((r) => submitInTx(r, ctx, id));
}
export const submit = submitOne;
export const submitMany = (d: Deps, ctx: Ctx, ids: unknown) => {
  if (!can.manageIn(ctx.actor)) throw forbidden();
  return runBulk(ids, (id) => submitOne(d, ctx, id));
};

/** Penaklik menyetujui surat (lanjut ke surat disposisi) atau meminta revisi dengan catatan. */
export async function review(d: Deps, ctx: Ctx, id: number, b: Body) {
  if (!can.tinjau(ctx.actor)) throw forbidden('Hanya penaklik yang dapat meninjau surat masuk');
  const aksi = oneOf(b.aksi, ['setuju', 'revisi'] as const, 'Keputusan');
  const catatan = aksi === 'revisi' ? str(b.catatan, 'Catatan revisi', { max: 1000 }) : str(b.catatan, 'Catatan', { max: 1000, required: false });
  await d.uow.run(async (r) => {
    const li = await loadLetterIn(r, ctx.actor, id);
    if (li.status !== 'MENUNGGU_TINJAUAN') throw conflict('Surat ini tidak sedang menunggu tinjauan');
    const staf = [...new Set([li.created_by, ...(await r.users.activeIdsByRole(['tu']))])];
    if (aksi === 'setuju') {
      await r.lettersIn.markForwarded(id);
      await r.journal.event({ letterInId: id, userId: ctx.actor.id, tipe: 'tinjau', teks: `Surat disetujui penaklik${catatan ? `: ${catatan}` : ''}. Buatkan dan unggah surat disposisi` });
      await r.journal.notify([...staf, ...(await r.users.activeIdsByRole(['pimpinan']))], { tipe: 'tinjauan', judul: 'Surat disetujui, siapkan surat disposisi', isi: `${li.no_agenda}: ${li.perihal}`, link: `/surat-masuk/${id}` }, ctx.actor.id);
    } else {
      await r.lettersIn.setStatus(id, 'PERLU_REVISI');
      await r.journal.event({ letterInId: id, userId: ctx.actor.id, tipe: 'tinjau', teks: `Penaklik meminta revisi: ${catatan}` });
      await r.journal.notify(staf, { tipe: 'tinjauan', judul: 'Surat perlu direvisi', isi: `${li.no_agenda}: ${catatan}`, link: `/surat-masuk/${id}` }, ctx.actor.id);
    }
    await auditFor(r, ctx, aksi === 'setuju' ? 'SURAT_DISETUJUI' : 'SURAT_PERLU_REVISI', 'letter_in', id, { catatan });
  });
}

/* ---------- Disposisi ---------- */

async function disposeOne(d: Deps, ctx: Ctx, id: number, b: Body) {
  const toUsers = (Array.isArray(b.to_user_ids) ? b.to_user_ids : []).map((x) => int(x, 'Penerima'));
  const toUnits = (Array.isArray(b.to_unit_ids) ? b.to_unit_ids : []).map((x) => int(x, 'Unit'));
  if (toUsers.length + toUnits.length === 0) throw invalid('Pilih minimal satu penerima disposisi');
  const allowedTindakan = new Set((await d.uow.read.refs.list('tindakan', true)).map((x) => x.nilai));
  const tindakan = (Array.isArray(b.tindakan) ? b.tindakan : []).filter((t): t is string => allowedTindakan.has(String(t)));
  if (tindakan.length === 0) throw invalid('Pilih minimal satu tindakan');
  const instruksi = str(b.instruksi, 'Instruksi', { max: 1500 });
  const deadline = dateStr(b.deadline, 'Batas waktu');
  const prioritas = oneOf(b.prioritas || 'Normal', PRIORITAS_DISPOSISI, 'Prioritas');
  const parentId = int(b.parent_id, 'Disposisi induk', { required: false });
  await d.uow.run(async (r) => {
    const li = await loadLetterIn(r, ctx.actor, id);
    if (isFinished(li.status)) throw conflict('Surat sudah selesai');
    if (PRA_DISPOSISI.includes(li.status)) throw conflict('Surat belum disetujui penaklik, jadi belum dapat didisposisikan');
    if (deadline < today()) throw invalid('Batas waktu tidak boleh sebelum hari ini');
    const parent = parentId ? await r.dispositions.lockInLetter(parentId, id) : null;
    if (parentId && !parent) throw notFound('Disposisi induk tidak ditemukan');
    const may = can.dispose(ctx.actor) || (parent && holdsDisposition(ctx.actor, parent) && is(ctx.actor, 'pejabat'));
    if (!may) throw forbidden('Hanya pimpinan, Tata Usaha, penaklik, atau pejabat penerima disposisi yang dapat menyerahkan disposisi');
    // Disposisi pertama diserahkan bersama surat disposisi yang sudah ditandatangani dan diunggah.
    if (!parentId && li.status === 'MENUNGGU_DISPOSISI' && (await r.attachments.countKategori('masuk', id, 'DISPOSISI')) === 0) {
      throw invalid('Unggah surat disposisi (kategori Surat Disposisi) dahulu sebelum menyerahkannya kepada pejabat atau koordinator');
    }
    for (const uid of toUsers) if (!(await r.users.isActive(uid))) throw invalid('Penerima tidak valid');
    for (const un of toUnits) if (!(await r.units.isActive(un))) throw invalid('Unit tidak valid');
    const created: number[] = [];
    const targets = [...toUsers.map((u) => ({ u, n: null })), ...toUnits.map((n) => ({ u: null, n }))];
    for (const t of targets) {
      const dispId = await r.dispositions.insert({ letterInId: id, parentId, fromUserId: ctx.actor.id, toUserId: t.u, toUnitId: t.n, tindakan, instruksi, deadline, prioritas });
      created.push(dispId);
      const label = t.u ? await r.users.name(t.u) : await r.units.name(t.n!);
      const recipients = t.u ? [t.u] : await r.users.unitRecipients(t.n!);
      await r.journal.notify(recipients, { tipe: 'disposisi', judul: 'Anda menerima disposisi baru', isi: `${li.no_agenda}: ${li.perihal}. Batas waktu ${deadline}`, link: `/surat-masuk/${id}` }, ctx.actor.id);
      await r.journal.event({ letterInId: id, userId: ctx.actor.id, tipe: parentId ? 'forward' : 'disposisi', teks: `${parentId ? 'Disposisi diteruskan' : 'Surat disposisi diserahkan'} kepada ${label}`, meta: { disposition_id: dispId, tindakan, deadline } });
    }
    if (parent) await r.dispositions.markForwarded(parent.id);
    await r.lettersIn.markDisposed(id, li.status);
    await recomputeStatus(r, id);
    await auditFor(r, ctx, parentId ? 'DISPOSISI_DITERUSKAN' : 'DISPOSISI_DIBERIKAN', 'letter_in', id, { disposisi: created, tindakan, deadline });
  });
}
export const dispose = disposeOne;
export const disposeMany = (d: Deps, ctx: Ctx, b: Body) => {
  if (!is(ctx.actor, 'superadmin', 'pimpinan')) throw forbidden('Hanya pimpinan yang dapat memberi disposisi untuk banyak surat');
  return runBulk(b.ids, (id) => disposeOne(d, ctx, id, b));
};

/* ---------- Tugas ---------- */

export async function assignTask(d: Deps, ctx: Ctx, id: number, b: Body) {
  const judul = str(b.judul, 'Judul tugas', { max: 200 });
  const deskripsi = str(b.deskripsi, 'Deskripsi', { max: 2000, required: false });
  const pic = int(b.pic_user_id, 'Penanggung jawab');
  const deadline = dateStr(b.deadline, 'Batas waktu');
  const start = dateStr(b.start_date, 'Tanggal mulai', { required: false }) || today();
  const prioritas = oneOf(b.prioritas || 'Normal', PRIORITAS, 'Prioritas');
  const dispId = int(b.disposition_id, 'Disposisi', { required: false });
  const checklist = (Array.isArray(b.checklist) ? b.checklist : []).map((t) => String(t).trim()).filter(Boolean).slice(0, 30).map((teks) => ({ teks: teks.slice(0, 200), selesai: false }));
  if (deadline < start) throw invalid('Batas waktu tidak boleh sebelum tanggal mulai');
  return d.uow.run(async (r) => {
    const li = await loadLetterIn(r, ctx.actor, id);
    if (isFinished(li.status)) throw conflict('Surat sudah selesai');
    const ds = await r.dispositions.rawForLetter(id);
    const holds = ds.some((x) => holdsDisposition(ctx.actor, x));
    if (!(is(ctx.actor, 'superadmin', 'pimpinan') || (is(ctx.actor, 'pejabat') && holds))) throw forbidden('Hanya pimpinan atau pejabat penerima disposisi yang dapat menugaskan');
    if (!(await r.users.isActive(pic))) throw invalid('Penanggung jawab tidak valid');
    if (dispId && !ds.some((x) => x.id === dispId)) throw invalid('Disposisi tidak terkait surat ini');
    const taskId = await r.tasks.insert({ letterInId: id, dispositionId: dispId, judul, deskripsi, picUserId: pic, assignerId: ctx.actor.id, startDate: start, deadline, prioritas, checklist });
    // Penugas yang memegang disposisi langsung otomatis dianggap sudah menerimanya.
    await r.dispositions.acceptHeldBy(id, ctx.actor.id);
    await r.journal.notify([pic], { tipe: 'tugas', judul: 'Anda menerima tugas baru', isi: `${judul} (${li.no_agenda}). Batas waktu ${deadline}`, link: `/tugas/${taskId}` }, ctx.actor.id);
    await r.journal.event({ letterInId: id, userId: ctx.actor.id, tipe: 'tugas', teks: `Tugas "${judul}" diberikan kepada ${await r.users.name(pic)}`, meta: { task_id: taskId, deadline } });
    await recomputeStatus(r, id);
    await auditFor(r, ctx, 'TUGAS_DIBUAT', 'task', taskId, { letter: id, pic, deadline });
    return { id: taskId };
  });
}

/* ---------- Dokumen ---------- */

export async function uploadDocuments(d: Deps, ctx: Ctx, id: number, b: Body, files: IncomingFile[]) {
  const allowed = KATEGORI_IN.filter((k) => !['SURAT', 'DISPOSISI'].includes(k) || can.manageIn(ctx.actor) || can.dispose(ctx.actor));
  const kategori = oneOf(b.kategori || 'PENDUKUNG', allowed, 'Kategori');
  if (files.length === 0) throw invalid('Pilih file yang akan diunggah');
  for (const f of files) d.files.validate(f);
  const taskId = int(b.task_id, 'Tugas', { required: false });
  return d.uow.run(async (r) => {
    const li = await loadLetterIn(r, ctx.actor, id);
    if (is(ctx.actor, 'viewer')) throw forbidden();
    if (li.status === 'DIARSIPKAN') throw conflict('Surat sudah diarsipkan');
    const saved = [];
    for (const f of files) {
      const a = await saveAttachment(d, r, { file: f, kategori, letterInId: id, taskId, userId: ctx.actor.id });
      saved.push(a);
      await r.journal.event({ letterInId: id, userId: ctx.actor.id, tipe: 'dokumen', teks: `Dokumen diunggah: ${a.nama} (versi ${a.versi})`, meta: { attachment_id: a.id, kategori } });
    }
    await auditFor(r, ctx, 'DOKUMEN_DIUNGGAH', 'letter_in', id, { berkas: saved.map((s) => s.nama), kategori });
    return saved;
  });
}

/* ---------- Komentar ---------- */

export async function comment(d: Deps, ctx: Ctx, id: number, b: Body) {
  const teks = str(b.teks, 'Komentar', { max: 2000 });
  if (is(ctx.actor, 'viewer')) throw forbidden();
  await d.uow.run(async (r) => {
    const li = await loadLetterIn(r, ctx.actor, id);
    await r.journal.event({ letterInId: id, userId: ctx.actor.id, tipe: 'komentar', teks });
    const names = mentionedUsernames(teks);
    for (const u of names.length ? await r.users.byUsernames(names) : []) {
      // Hanya yang memang boleh melihat surat ini yang diberi tahu.
      if (await r.lettersIn.isVisibleTo(u, id)) {
        await r.journal.notify([u.id], { tipe: 'komentar', judul: `${ctx.actor.nama} menyebut Anda`, isi: teks.slice(0, 140), link: `/surat-masuk/${id}` }, ctx.actor.id);
      }
    }
    await auditFor(r, ctx, 'KOMENTAR', 'letter_in', id, { panjang: teks.length, no_agenda: li.no_agenda });
  });
}

/* ---------- Konfirmasi ke pengirim ---------- */

export async function confirm(d: Deps, ctx: Ctx, id: number, b: Body, bukti: IncomingFile | null) {
  const data = {
    tanggal: dateStr(b.tanggal, 'Tanggal konfirmasi'),
    metode: await refValue(d.uow.read, 'metode_konfirmasi', b.metode, 'Cara mengabari'),
    pihak: str(b.pihak, 'Pihak yang dikonfirmasi', { max: 200 }),
    hasil: str(b.hasil, 'Hasil konfirmasi', { max: 1500 }),
    catatan: str(b.catatan, 'Catatan', { max: 1000, required: false }),
  };
  if (bukti) d.files.validate(bukti);
  return d.uow.run(async (r) => {
    const li = await loadLetterIn(r, ctx.actor, id);
    if (isFinished(li.status)) throw conflict('Surat sudah selesai');
    if (is(ctx.actor, 'viewer')) throw forbidden();
    if (is(ctx.actor, 'pelaksana') && !(await r.tasks.hasPic(id, ctx.actor.id))) throw forbidden('Hanya pelaksana yang memegang tugas pada surat ini yang dapat mencatat konfirmasi');
    const attId = bukti ? (await saveAttachment(d, r, { file: bukti, kategori: 'BUKTI', letterInId: id, userId: ctx.actor.id })).id : null;
    const cid = await r.confirmations.insert({ letterInId: id, ...data, buktiAttachmentId: attId, userId: ctx.actor.id });
    await r.journal.event({ letterInId: id, userId: ctx.actor.id, tipe: 'konfirmasi', teks: `Konfirmasi kepada ${data.pihak} melalui ${data.metode.toLowerCase()}: ${data.hasil}` });
    await auditFor(r, ctx, 'KONFIRMASI_DICATAT', 'letter_in', id, data);
    return { id: cid };
  });
}

/* ---------- Selesai dan arsip ---------- */

export async function finish(d: Deps, ctx: Ctx, id: number) {
  if (!is(ctx.actor, 'superadmin', 'tu', 'pimpinan', 'pejabat')) throw forbidden();
  await d.uow.run(async (r) => {
    const li = await loadLetterIn(r, ctx.actor, id);
    if (isFinished(li.status)) throw conflict('Surat sudah selesai');
    const f = await r.lettersIn.completionFacts(id);
    const s = completionChecks(f.tasks, f.outs, f.confirmations);
    if (!s.ok) throw invalid(`Syarat penyelesaian belum terpenuhi: ${s.checks.filter((c) => !c.ok).map((c) => c.label).join('; ')}`);
    await r.lettersIn.finish(id);
    await r.dispositions.finishForLetter(id);
    await r.journal.event({ letterInId: id, userId: ctx.actor.id, tipe: 'selesai', teks: 'Seluruh tindak lanjut dinyatakan selesai' });
    await r.journal.notify(await r.lettersIn.participants(id), { tipe: 'selesai', judul: 'Surat dinyatakan selesai', isi: `${li.no_agenda}: ${li.perihal}`, link: `/surat-masuk/${id}` }, ctx.actor.id);
    await auditFor(r, ctx, 'SURAT_SELESAI', 'letter_in', id);
  });
}

async function archiveOne(d: Deps, ctx: Ctx, id: number) {
  if (!can.manageIn(ctx.actor)) throw forbidden();
  await d.uow.run(async (r) => {
    const li = await loadLetterIn(r, ctx.actor, id);
    if (li.status !== 'SELESAI') throw conflict('Hanya surat berstatus selesai yang dapat diarsipkan');
    await r.lettersIn.archive(id);
    await r.journal.event({ letterInId: id, userId: ctx.actor.id, tipe: 'arsip', teks: 'Surat diarsipkan' });
    await auditFor(r, ctx, 'SURAT_DIARSIPKAN', 'letter_in', id);
  });
}
export const archive = archiveOne;
export const archiveMany = (d: Deps, ctx: Ctx, ids: unknown) => {
  if (!can.manageIn(ctx.actor)) throw forbidden();
  return runBulk(ids, (id) => archiveOne(d, ctx, id));
};

/* ---------- Pelacakan oleh pengirim ---------- */

const trackingView = (ctx: Ctx, li: { track_code: string; track_enabled: boolean; sifat: string }) => ({
  kode: formatTrackCode(li.track_code), url: `${ctx.baseUrl}/lacak/${li.track_code}`, aktif: li.track_enabled, rahasia: li.sifat === 'Rahasia',
});

export async function trackingInfo(d: Deps, ctx: Ctx, id: number) {
  const li = await loadLetterIn(d.uow.read, ctx.actor, id);
  if (!(can.manageIn(ctx.actor) || can.dispose(ctx.actor))) throw forbidden();
  const v = trackingView(ctx, li);
  return { ...v, qr: v.aktif ? await d.qr.toDataUrl(v.url, 240) : null };
}

/**
 * Tanda terima untuk pengirim: bukti surat sudah diterima, beserta kode unik dan QR menuju halaman lacak.
 * Dibuat otomatis untuk setiap surat masuk; surat Rahasia tidak mendapat kode kecuali TU mengaktifkannya.
 */
export async function receipt(d: Deps, ctx: Ctx, id: number) {
  if (!can.manageIn(ctx.actor)) throw forbidden('Tanda terima dicetak oleh Tata Usaha');
  const r = d.uow.read;
  const li = await loadLetterIn(r, ctx.actor, id);
  const kantor = (await r.settings.get<Record<string, string>>('instansi')) || {};
  const v = trackingView(ctx, li);
  return {
    letter: { id: li.id, no_agenda: li.no_agenda, no_surat: li.no_surat, tgl_surat: li.tgl_surat, tgl_diterima: li.tgl_diterima, asal: li.asal, instansi: li.instansi, perihal: li.perihal, sifat: li.sifat, lampiran: li.lampiran },
    kantor,
    tracking: { ...v, qr: v.aktif ? await d.qr.toDataUrl(v.url, 280) : null },
    penerima: ctx.actor.nama,
  };
}

export async function setTracking(d: Deps, ctx: Ctx, id: number, b: Body) {
  if (!can.manageIn(ctx.actor)) throw forbidden();
  const aksi = oneOf(b.aksi, ['aktifkan', 'nonaktifkan', 'buat_ulang'] as const, 'Aksi');
  return d.uow.run(async (r) => {
    const li = await loadLetterIn(r, ctx.actor, id);
    const code = aksi === 'buat_ulang' ? newTrackCode() : li.track_code;
    const aktif = aksi === 'buat_ulang' ? true : aksi === 'aktifkan';
    await r.lettersIn.setTracking(id, code, aktif);
    const teks = aksi === 'buat_ulang' ? 'Kode pelacakan dibuat ulang, tautan lama tidak berlaku' : aktif ? 'Pelacakan oleh pengirim diaktifkan' : 'Pelacakan oleh pengirim dimatikan';
    await r.journal.event({ letterInId: id, userId: ctx.actor.id, tipe: 'pelacakan', teks });
    await auditFor(r, ctx, 'PELACAKAN_DIUBAH', 'letter_in', id, { aksi });
    return trackingView(ctx, { ...li, track_code: code, track_enabled: aktif });
  });
}

/* ---------- Lembar disposisi untuk dicetak ---------- */

export async function dispositionSheet(d: Deps, ctx: Ctx, id: number) {
  const r = d.uow.read;
  const li = await loadLetterIn(r, ctx.actor, id);
  if (!(can.manageIn(ctx.actor) || can.dispose(ctx.actor) || is(ctx.actor, 'pejabat'))) throw forbidden();
  const [dispositions, instansi] = await Promise.all([r.dispositions.sheetRows(id), r.settings.get<Record<string, string>>('instansi')]);
  const { track_code: _t, ...letter } = li;
  return { letter, dispositions, instansi: instansi || {}, qr: await d.qr.toDataUrl(statusUrl(ctx, li.qr_token), 180) };
}

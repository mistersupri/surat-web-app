import { forbidden, invalid, isAppError, notFound } from '@/domain/errors';
import { can, is } from '@/domain/roles';
import { klasifikasiFromNomor } from '@/domain/reference';
import { normalizeTrackCode, publicSteps, TRACK_EXPIRY_DAYS } from '@/domain/tracking';
import { auditFor, type AnonCtx, type Ctx, type Deps } from './context';
import type { IncomingFile, OcrKind } from './ports';
import { loadLetterIn, loadLetterOut } from './shared';

/** Semua file diambil lewat sini; tidak ada folder publik. Hak akses mengikuti surat induknya. */
export async function openAttachment(d: Deps, ctx: Ctx, id: number) {
  const r = d.uow.read;
  const a = await r.attachments.find(id);
  if (!a) throw notFound('File tidak ditemukan');
  if (a.letter_in_id) {
    if (is(ctx.actor, 'viewer')) throw forbidden('Pemantau tidak dapat membuka dokumen');
    await loadLetterIn(r, ctx.actor, a.letter_in_id);
  } else if (a.letter_out_id) {
    await loadLetterOut(r, ctx.actor, a.letter_out_id);
  }
  await d.uow.run((w) => auditFor(w, ctx, 'FILE_DIBUKA', 'attachment', a.id, { nama: a.nama }));
  return { body: await d.files.read(a.path), mime: a.mime, nama: a.nama };
}

const isImage = (b: Buffer) =>
  (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) ||
  (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) ||
  (b.subarray(0, 4).toString() === 'RIFF' && b.subarray(8, 12).toString() === 'WEBP');
const isPdf = (b: Buffer) => b.subarray(0, 5).toString('latin1') === '%PDF-';

/**
 * Baca foto atau PDF surat. Hasilnya hanya usulan: pengguna tetap memeriksa dan menyimpan sendiri.
 * kind "masuk": surat dari pihak lain (Tata Usaha). kind "keluar": pindaian surat kantor sendiri yang sudah
 * ditandatangani (siapa pun yang boleh mencatat surat keluar).
 */
export async function readLetterPhoto(d: Deps, ctx: Ctx, file: IncomingFile | null, kind: OcrKind = 'masuk') {
  if (kind === 'masuk' ? !is(ctx.actor, 'superadmin', 'tu') : !can.writeOut(ctx.actor)) throw forbidden();
  d.limiter.hit(`ocr:${ctx.actor.id}`, 10 * 60 * 1000, 20);
  if (!file) throw invalid('Pilih foto atau PDF surat');
  if (file.buffer.length > 12 * 1024 * 1024) throw invalid('File terlalu besar (maks 12 MB)');
  const pdf = isPdf(file.buffer);
  if (!pdf && !isImage(file.buffer)) throw invalid('Format file tidak didukung. Gunakan JPG, PNG, WebP, atau PDF (foto HEIC dari iPhone: ubah ke JPG, atau atur kamera ke "Paling Kompatibel")');
  let out;
  try {
    out = await d.ocr.recognize(file.buffer, kind);
  } catch (e) {
    // PDF terkunci atau kosong: pesan dari pembaca PDF sudah jelas untuk pengguna
    if (isAppError(e)) throw e;
    console.error('OCR gagal', e);
    throw invalid(pdf ? 'PDF tidak dapat dibaca. Coba unggah foto atau pindaian suratnya' : 'Foto tidak dapat dibaca. Coba foto ulang dengan pencahayaan merata');
  }
  const fields = await tidyOcrFields(d, out.fields, kind, out.pages);
  await d.uow.run((r) => auditFor(r, ctx, 'OCR_SURAT', 'ocr', null, { jenis: kind, ukuran: file.buffer.length, pdf, mesin: out.quality.engine ?? null, keyakinan: out.quality.meanConf, terbaca: Object.keys(fields) }));
  return { fields, missing: out.missing, quality: out.quality, text: out.text, ...(out.preview ? { preview: out.preview } : {}), ...(out.pages ? { pages: out.pages } : {}) };
}

type OcrFields = Record<string, { value: string; conf: number; review?: boolean }>;

/**
 * Rapikan hasil baca dengan data kantor: jenis surat mengikuti ejaan di Data Referensi, kode klasifikasi dicari di
 * nomor surat bila belum terbaca, dan untuk PDF surat keluar tanpa keterangan lampiran, halaman setelah halaman
 * pertama dihitung sebagai lampiran (ditandai untuk diperiksa).
 */
async function tidyOcrFields(d: Deps, raw: OcrFields, kind: OcrKind, pages?: number) {
  const fields: OcrFields = { ...raw };
  const r = d.uow.read;
  if (fields.jenis) {
    const v = fields.jenis.value.trim();
    const hit = v.toLowerCase() === 'surat dinas' ? 'Surat Dinas' : await r.refs.canonical('jenis_surat', v);
    if (hit) fields.jenis = { ...fields.jenis, value: hit };
    else delete fields.jenis;
  }
  const nomor = fields[kind === 'masuk' ? 'no_surat' : 'nomor_surat']?.value;
  const kodes = (await r.klasifikasi.options()).map((k) => k.kode);
  if (fields.kode_klasifikasi) {
    const known = kodes.find((k) => k.toUpperCase() === fields.kode_klasifikasi.value.toUpperCase());
    if (known) fields.kode_klasifikasi = { ...fields.kode_klasifikasi, value: known };
  } else if (nomor) {
    const k = klasifikasiFromNomor(nomor, kodes);
    if (k) fields.kode_klasifikasi = { value: k, conf: fields[kind === 'masuk' ? 'no_surat' : 'nomor_surat'].conf };
  }
  if (kind === 'keluar' && pages && pages > 1 && !fields.lampiran?.value) {
    fields.lampiran = { value: `${pages - 1} lembar`, conf: 60, review: true };
  }
  return fields;
}

const NOT_FOUND = 'Kode tidak ditemukan atau sudah tidak berlaku';

/**
 * Pelacakan publik tanpa login. Aman karena kode acak 100 bit, pembatas laju per alamat, jawaban
 * yang sama untuk kode salah, dimatikan, atau kedaluwarsa, dan isi terbatas pada tahapan umum.
 */
export async function track(d: Deps, ctx: AnonCtx, raw: string) {
  // Alamat tidak diketahui: semua pengunjung berbagi satu ember yang lebih longgar.
  d.limiter.hit(`lacak:${ctx.ip ?? 'bersama'}`, 10 * 60 * 1000, ctx.ip ? 30 : 300);
  const code = normalizeTrackCode(raw);
  if (!code) throw notFound(NOT_FOUND);
  const l = await d.uow.read.lettersIn.trackingFacts(code);
  if (!l || !l.track_enabled) throw notFound(NOT_FOUND);
  if (l.selesai_at && Date.now() - new Date(l.selesai_at).getTime() > TRACK_EXPIRY_DAYS * 86_400_000) throw notFound(NOT_FOUND);
  return publicSteps(l);
}

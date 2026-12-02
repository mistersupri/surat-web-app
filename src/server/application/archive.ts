import { conflict, forbidden, invalid, notFound } from '@/domain/errors';
import { can } from '@/domain/roles';
import { int, oneOf, str } from '@/domain/validation';
import { auditFor, runBulk, runRows, type Ctx, type Deps } from './context';
import { archiveSearch } from './insight';
import { klasifikasiValue } from './reference';
import type { Arah, BerkasFilter, BerkasInput } from './ports';
import { loadLetterIn, loadLetterOut } from './shared';

/**
 * Arsip berkas: berkas adalah map arsip (nomor, judul, klasifikasi, tahun, lokasi simpan) yang isinya surat masuk dan
 * keluar. Daftar berkas memuat berkasnya, daftar isi berkas memuat surat di dalamnya.
 */
type Body = Record<string, unknown>;
const requireManage = (ctx: Ctx) => { if (!can.archive(ctx.actor)) throw forbidden('Hanya Tata Usaha dan penaklik yang dapat mengelola berkas arsip'); };

const filterOf = (q: Record<string, string | undefined>): BerkasFilter => ({
  q: q.q?.slice(0, 100), tahun: int(q.tahun, 'Tahun', { required: false, min: 2000, max: 2100 }) ?? null,
  aktif: q.aktif === '1' ? true : q.aktif === '0' ? false : null, klasifikasi: q.klasifikasi?.slice(0, 30) || undefined,
});

export const listBerkas = (d: Deps, _ctx: Ctx, q: Record<string, string | undefined>) => d.uow.read.berkas.list(filterOf(q), q);

async function berkasBody(d: Deps, b: Body): Promise<BerkasInput> {
  return {
    nomor: str(b.nomor, 'Nomor berkas', { max: 60 }),
    judul: str(b.judul, 'Judul berkas', { max: 300 }),
    kode_klasifikasi: await klasifikasiValue(d.uow.read, b.kode_klasifikasi),
    tahun: int(b.tahun || new Date().getFullYear(), 'Tahun', { min: 2000, max: 2100 }),
    lokasi: str(b.lokasi, 'Lokasi simpan', { max: 120, required: false }),
    keterangan: str(b.keterangan, 'Keterangan', { max: 500, required: false }),
  };
}

export async function createBerkas(d: Deps, ctx: Ctx, b: Body) {
  requireManage(ctx);
  const v = await berkasBody(d, b);
  return d.uow.run(async (r) => {
    if (await r.berkas.idByNomor(v.tahun, v.nomor)) throw invalid(`Berkas nomor ${v.nomor} tahun ${v.tahun} sudah ada`);
    const id = await r.berkas.insert(v, ctx.actor.id);
    await auditFor(r, ctx, 'BERKAS_DIBUAT', 'berkas', id, { nomor: v.nomor, tahun: v.tahun });
    return { id };
  });
}

export async function updateBerkas(d: Deps, ctx: Ctx, id: number, b: Body) {
  requireManage(ctx);
  const v = { ...(await berkasBody(d, b)), aktif: b.aktif !== false };
  await d.uow.run(async (r) => {
    const other = await r.berkas.idByNomor(v.tahun, v.nomor);
    if (other && other !== id) throw invalid(`Berkas nomor ${v.nomor} tahun ${v.tahun} sudah ada`);
    if (!(await r.berkas.update(id, v))) throw notFound('Berkas tidak ditemukan');
    await auditFor(r, ctx, 'BERKAS_DIUBAH', 'berkas', id, { nomor: v.nomor, aktif: v.aktif });
  });
}

export function setBerkasActive(d: Deps, ctx: Ctx, b: Body) {
  requireManage(ctx);
  const aktif = Boolean(b.aktif);
  return runBulk(b.ids, (id) => d.uow.run(async (r) => {
    if (!(await r.berkas.setActive(id, aktif))) throw notFound('Berkas tidak ditemukan');
    await auditFor(r, ctx, aktif ? 'BERKAS_DIAKTIFKAN' : 'BERKAS_DITUTUP', 'berkas', id, { massal: true });
  }));
}

/** Hapus berkas (bukan surat di dalamnya): surat tetap ada, hanya keterkaitannya dengan berkas yang hilang. */
async function removeBerkasOne(d: Deps, ctx: Ctx, id: number) {
  await d.uow.run(async (r) => {
    const cur = await r.berkas.find(id);
    if (!cur) throw notFound('Berkas tidak ditemukan');
    await r.berkas.remove(id);
    await auditFor(r, ctx, 'BERKAS_DIHAPUS', 'berkas', id, { nomor: cur.nomor, isi: cur.jumlah_isi });
  });
}
export function removeBerkas(d: Deps, ctx: Ctx, id: number) { requireManage(ctx); return removeBerkasOne(d, ctx, id); }
export function removeBerkasMany(d: Deps, ctx: Ctx, b: Body) { requireManage(ctx); return runBulk(b.ids, (id) => removeBerkasOne(d, ctx, id)); }

/* ---------- Isi berkas ---------- */

export async function berkasDetail(d: Deps, ctx: Ctx, id: number) {
  const berkas = await d.uow.read.berkas.find(id);
  if (!berkas) throw notFound('Berkas tidak ditemukan');
  return { berkas, isi: await d.uow.read.berkas.isi(ctx.actor, id), bisaKelola: can.archive(ctx.actor) };
}

export async function searchLetters(d: Deps, ctx: Ctx, id: number, q: Record<string, string | undefined>) {
  requireManage(ctx);
  const text = String(q.q || '').trim().slice(0, 100);
  // Kata kunci boleh kosong (daftar surat terbaru); bila diisi minimal 2 huruf. Berhalaman agar daftar panjang tetap ringan.
  if (text && text.length < 2) throw invalid('Kata kunci minimal 2 huruf');
  const pageSize = Math.min(Math.max(parseInt(q.pageSize || '', 10) || 10, 1), 50);
  const page = Math.max(parseInt(q.page || '', 10) || 1, 1);
  const r = await d.uow.read.berkas.searchLetters(ctx.actor, text, id, { limit: pageSize, offset: (page - 1) * pageSize });
  return { ...r, page, pageSize };
}

/** Tambahkan surat ke berkas. `items`: [{ arah, id }]; surat yang sudah ada di berkas dilewati. */
export async function addIsi(d: Deps, ctx: Ctx, id: number, b: Body) {
  requireManage(ctx);
  const items = (Array.isArray(b.items) ? b.items : []).slice(0, 200) as { arah?: unknown; id?: unknown }[];
  if (!items.length) throw invalid('Pilih surat yang akan dimasukkan ke berkas');
  const keterangan = str(b.keterangan, 'Keterangan', { max: 300, required: false });
  return d.uow.run(async (r) => {
    if (!(await r.berkas.find(id))) throw notFound('Berkas tidak ditemukan');
    let ditambah = 0;
    for (const it of items) {
      const arah = oneOf(it.arah, ['masuk', 'keluar'] as const, 'Arah surat');
      const letterId = int(it.id, 'Surat');
      if (arah === 'masuk') await loadLetterIn(r, ctx.actor, letterId); else await loadLetterOut(r, ctx.actor, letterId);
      if (await r.berkas.addIsi(id, arah, letterId, ctx.actor.id, keterangan)) ditambah++;
    }
    await auditFor(r, ctx, 'BERKAS_ISI_DITAMBAH', 'berkas', id, { jumlah: ditambah });
    return { ditambah, dilewati: items.length - ditambah };
  });
}

export async function removeIsi(d: Deps, ctx: Ctx, id: number, isiId: number) {
  requireManage(ctx);
  await d.uow.run(async (r) => {
    if (!(await r.berkas.removeIsi(id, isiId))) throw notFound('Surat tidak ada di berkas ini');
    await auditFor(r, ctx, 'BERKAS_ISI_DIKELUARKAN', 'berkas', id, { isi: isiId });
  });
}

/* ---------- Ekspor ---------- */

const ARAH = { masuk: 'Surat masuk', keluar: 'Surat keluar' } as const;

export async function exportBerkas(d: Deps, ctx: Ctx, q: Record<string, string | undefined>) {
  const rows = await d.uow.read.berkas.all(filterOf(q));
  return {
    columns: ['Nomor berkas', 'Judul', 'Tahun', 'Klasifikasi', 'Lokasi simpan', 'Jumlah surat', 'Keterangan', 'Status'],
    rows: rows.map((b) => [b.nomor, b.judul, b.tahun, b.kode_klasifikasi, b.lokasi, b.jumlah_isi, b.keterangan, b.aktif ? 'Terbuka' : 'Ditutup']),
  };
}

/** Daftar isi berkas: setiap surat di dalam berkas, dengan kategorinya (arah dan jenis surat). `id` kosong = semua berkas. */
export async function exportIsi(d: Deps, ctx: Ctx, id: number | null, q: Record<string, string | undefined>) {
  const ids = id ? [id] : (await d.uow.read.berkas.all(filterOf(q))).map((b) => b.id);
  const rows = ids.length ? await d.uow.read.berkas.allIsi(ctx.actor, ids) : [];
  return {
    columns: ['Nomor berkas', 'Judul berkas', 'No. urut', 'Kategori surat', 'Jenis surat', 'No. agenda', 'Nomor surat', 'Tanggal surat', 'Perihal', 'Pihak', 'Keterangan'],
    rows: rows.map((x, i, all) => [x.berkas_nomor, x.berkas_judul, all.slice(0, i).filter((y) => y.berkas_id === x.berkas_id).length + 1, ARAH[x.arah], x.jenis, x.no_agenda, x.nomor, x.tanggal, x.perihal, x.pihak, x.keterangan]),
  };
}

/** Tabel surat arsip (masuk dan keluar bersama) menurut filter: timestamp pencatatan, nomor surat, jenis, tanggal, perihal. */
export async function exportLetters(d: Deps, ctx: Ctx, q: Record<string, string | undefined>) {
  const items: Awaited<ReturnType<typeof archiveSearch>>['items'] = [];
  for (let page = 1; page <= 50; page++) {
    const p = await archiveSearch(d, ctx, { ...q, page: String(page), pageSize: '100' });
    items.push(...p.items);
    if (items.length >= p.total || p.items.length === 0) break;
  }
  return {
    columns: ['Timestamp', 'Kategori', 'No. agenda', 'Nomor surat', 'Jenis surat', 'Tanggal surat', 'Perihal', 'Pihak', 'Klasifikasi', 'Sifat', 'Dokumen'],
    rows: items.map((x) => [x.dibuat, ARAH[x.arah], x.no_agenda, x.nomor, x.jenis, x.tanggal, x.perihal, x.pihak, x.kode_klasifikasi, x.sifat, x.dokumen]),
  };
}

/* ---------- Impor ---------- */

/** Impor berkas. Kolom: nomor_berkas, judul (wajib), tahun, klasifikasi, lokasi, keterangan. Berkas yang sudah ada (tahun dan nomor sama) diperbarui. */
export function importBerkas(d: Deps, ctx: Ctx, rows: Record<string, string>[]) {
  requireManage(ctx);
  return runRows(rows, async (x) => {
    const b = { nomor: x.nomor_berkas || x.nomor, judul: x.judul, tahun: x.tahun || undefined, kode_klasifikasi: x.klasifikasi || x.kode_klasifikasi, lokasi: x.lokasi_simpan || x.lokasi, keterangan: x.keterangan };
    const v = await berkasBody(d, b);
    const id = await d.uow.read.berkas.idByNomor(v.tahun, v.nomor);
    if (id) { await updateBerkas(d, ctx, id, { ...b, aktif: true }); return { id }; }
    return createBerkas(d, ctx, b);
  });
}

/**
 * Impor isi berkas. Kolom: nomor_berkas, tahun (bila nomor sama dipakai di beberapa tahun), no_agenda atau nomor_surat,
 * kategori ("Surat masuk" atau "Surat keluar", opsional bila nomor tidak ambigu), keterangan.
 */
export function importIsi(d: Deps, ctx: Ctx, rows: Record<string, string>[]) {
  requireManage(ctx);
  return runRows(rows, async (x) => {
    const nomor = (x.nomor_berkas || x.nomor || '').trim();
    if (!nomor) throw invalid('Nomor berkas wajib diisi');
    const tahun = x.tahun ? int(x.tahun, 'Tahun', { min: 2000, max: 2100 }) : null;
    const all = (await d.uow.read.berkas.all({ q: nomor, tahun, aktif: null })).filter((b) => b.nomor.toLowerCase() === nomor.toLowerCase());
    if (all.length === 0) throw invalid(`Berkas ${nomor}${tahun ? ` tahun ${tahun}` : ''} tidak ditemukan. Impor daftar berkas lebih dulu`);
    if (all.length > 1) throw invalid(`Nomor berkas ${nomor} ada di beberapa tahun. Isi kolom Tahun`);
    const ref = (x.no_agenda || x.nomor_surat || '').trim();
    if (!ref) throw invalid('Isi No. agenda atau Nomor surat');
    const kat = (x.kategori || x.arah || '').toLowerCase();
    const arah: Arah | null = kat.includes('masuk') ? 'masuk' : kat.includes('keluar') ? 'keluar' : null;
    const found = await d.uow.read.berkas.letterByRef(ctx.actor, ref, arah);
    if (found.length === 0) throw invalid(`Surat "${ref}" tidak ditemukan`);
    if (found.length > 1) throw invalid(`"${ref}" cocok dengan lebih dari satu surat. Isi kolom Kategori (Surat masuk atau Surat keluar)`);
    const res = await addIsi(d, ctx, all[0].id, { items: [{ arah: found[0].arah, id: found[0].id }], keterangan: x.keterangan });
    if (res.ditambah === 0) throw conflict('Surat sudah ada di berkas ini');
  });
}

export const IMPORT_TEMPLATES = {
  berkas: { columns: ['Nomor berkas', 'Judul', 'Tahun', 'Klasifikasi', 'Lokasi simpan', 'Keterangan'], example: ['001', 'Berkas Data Peserta Didik', '2026', 'PK.00.00', 'Lemari A, rak 2', ''] },
  isi: { columns: ['Nomor berkas', 'Tahun', 'Kategori', 'No. agenda', 'Nomor surat', 'Keterangan'], example: ['001', '2026', 'Surat masuk', 'SM-2026-000001', '', ''] },
} as const;

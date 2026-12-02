import { forbidden, invalid } from '@/domain/errors';
import { BULAN } from '@/domain/calendar';
import { isFinished, letterInAbilities, STATUS_IN, type StatusIn } from '@/domain/letter-in';
import { letterOutAbilities, STATUS_OUT, type StatusOut } from '@/domain/letter-out';
import { can } from '@/domain/roles';
import { slaIndicator } from '@/domain/sla';
import { dateStr, int, oneOf } from '@/domain/validation';
import type { Ctx, Deps } from './context';

/* ---------- Beranda ---------- */

export async function dashboard(d: Deps, ctx: Ctx) {
  const q = d.uow.read.insightQueries;
  const u = ctx.actor;
  const year = new Date().getFullYear();
  const out: Record<string, unknown> = { roles: u.roles, counts: await q.countsIn(u, year), keluar: await q.countsOut(u, year) };
  if (can.approve(u)) {
    const [perlu, perhatian, monthly, perUnit, avg] = await Promise.all([
      q.awaitingDisposition(), q.tasksNeedingAttention(), q.monthly(year), q.perUnit(), q.averageDaysToFinish(),
    ]);
    Object.assign(out, {
      perlu_disposisi: perlu, tugas_perhatian: perhatian,
      per_bulan: BULAN.map((nama, i) => ({ bulan: nama.slice(0, 3), masuk: monthly.masuk[i + 1] || 0, selesai: monthly.selesai[i + 1] || 0 })),
      per_unit: perUnit, rata_hari_selesai: avg,
    });
  }
  if (can.manageIn(u)) {
    const [antrian, nomor, monthly] = await Promise.all([q.notForwarded(), q.lastNumber(), q.monthly(year)]);
    Object.assign(out, { antrian_tu: antrian, nomor_terakhir: nomor });
    if (!out.per_bulan) out.per_bulan = BULAN.map((nama, i) => ({ bulan: nama.slice(0, 3), masuk: monthly.masuk[i + 1] || 0, selesai: monthly.selesai[i + 1] || 0 }));
  }
  if (can.tinjau(u)) out.antrian_tinjau = await q.awaitingReview();
  if (can.work(u)) {
    const [tugas, disp, terdekat] = await Promise.all([q.myTaskCounts(u.id), q.newDispositionsFor(u), q.myNearestTasks(u.id)]);
    Object.assign(out, { tugas_saya: tugas, disposisi_baru: disp, tugas_terdekat: terdekat.map((x) => ({ ...x, sla: slaIndicator(x.deadline) })) });
  }
  return out;
}

/* ---------- Perlu tindakan ---------- */

/**
 * Surat yang sedang menunggu tindakan dan dapat dikerjakan pengguna ini. Tindakan dihitung dari izin yang sama dengan halaman
 * detail surat (letterInAbilities, letterOutAbilities), jadi daftar ini tidak pernah menawarkan sesuatu yang nanti ditolak.
 */
export async function actionQueue(d: Deps, ctx: Ctx) {
  const u = ctx.actor;
  const { masuk, keluar } = await d.uow.read.insightQueries.actionable(u);
  const items: { arah: 'masuk' | 'keluar'; id: number; no_agenda: string; perihal: string; pihak: string; status: string; statusLabel: string; tanggal: string; aksi: string[] }[] = [];
  for (const l of masuk as unknown as { id: number; no_agenda: string; perihal: string; pihak: string; status: StatusIn; tanggal: string }[]) {
    const a = letterInAbilities(u, l, [], []);
    const aksi = [a.ajukan && 'Ajukan untuk ditinjau', a.tinjau && 'Tinjau', a.disposisi && 'Disposisikan'].filter(Boolean) as string[];
    if (aksi.length) items.push({ arah: 'masuk', id: l.id, no_agenda: l.no_agenda, perihal: l.perihal, pihak: l.pihak, status: l.status, statusLabel: STATUS_IN[l.status], tanggal: l.tanggal, aksi });
  }
  for (const l of keluar as unknown as { id: number; no_agenda: string; perihal: string; pihak: string; status: StatusOut; created_by: number; tanggal: string }[]) {
    const a = letterOutAbilities(u, l);
    const aksi = [a.ajukan && 'Revisi dan ajukan ulang', a.periksa && 'Periksa', a.paraf && 'Paraf', a.ttd && 'Unggah bertanda tangan', a.kirim && 'Catat pengiriman'].filter(Boolean) as string[];
    if (aksi.length) items.push({ arah: 'keluar', id: l.id, no_agenda: l.no_agenda, perihal: l.perihal, pihak: l.pihak, status: l.status, statusLabel: STATUS_OUT[l.status], tanggal: l.tanggal, aksi });
  }
  return items;
}

/* ---------- Pencarian ---------- */

export async function search(d: Deps, ctx: Ctx, q: Record<string, string | undefined>) {
  const f = {
    q: String(q.q || '').trim().slice(0, 100),
    jenis: oneOf(q.jenis || 'semua', ['semua', 'masuk', 'keluar'] as const, 'Jenis'),
    from: dateStr(q.from, 'Dari tanggal', { required: false }),
    to: dateStr(q.to, 'Sampai tanggal', { required: false }),
    status: q.status || null, sifat: q.sifat || null, prioritas: q.prioritas || null,
    unit: int(q.unit, 'Unit', { required: false }),
    pic: int(q.pic, 'PIC', { required: false }),
    tahun: int(q.tahun, 'Tahun', { required: false, min: 2000, max: 2100 }),
  };
  const results: Record<string, unknown>[] = [];
  if (f.jenis !== 'keluar') {
    for (const x of await d.uow.read.insightQueries.searchIn(ctx.actor, f)) {
      results.push({ ...x, tipe: 'masuk', statusLabel: STATUS_IN[x.status as StatusIn], sla: slaIndicator(x.deadline, new Date(), isFinished(x.status)) });
    }
  }
  if (f.jenis !== 'masuk' && !f.sifat && !f.prioritas) {
    for (const x of await d.uow.read.insightQueries.searchOut(ctx.actor, f)) results.push({ ...x, tipe: 'keluar', statusLabel: STATUS_OUT[x.status as StatusOut] });
  }
  return results.sort((a, b) => String(b.tanggal).localeCompare(String(a.tanggal)));
}

/* ---------- Arsip ---------- */

export async function archiveTree(d: Deps, ctx: Ctx) {
  const { masuk, keluar } = await d.uow.read.insightQueries.archiveCounts(ctx.actor);
  const years = [...new Set([...masuk, ...keluar].map((x) => x.tahun))].sort((a, b) => b - a);
  const month = (rows: typeof masuk, tahun: number) => BULAN.map((nama, i) => ({ bulan: i + 1, nama, jumlah: rows.find((x) => x.tahun === tahun && x.bulan === i + 1)?.n || 0 }));
  return years.map((tahun) => ({ tahun, masuk: month(masuk, tahun), keluar: month(keluar, tahun) }));
}

export function archiveList(d: Deps, ctx: Ctx, q: Record<string, string | undefined>) {
  return d.uow.read.insightQueries.archiveList(ctx.actor, {
    tahun: int(q.tahun, 'Tahun', { min: 2000, max: 2100 }),
    bulan: int(q.bulan, 'Bulan', { min: 1, max: 12 }),
    jenis: oneOf(q.jenis, ['masuk', 'keluar'] as const, 'Jenis'),
  });
}

/** Saring arsip: arah (masuk/keluar), tahun, bulan, rentang tanggal, jenis, klasifikasi, sifat, instansi, dan kata kunci. */
export function archiveSearch(d: Deps, ctx: Ctx, q: Record<string, string | undefined>) {
  return d.uow.read.insightQueries.archiveSearch(ctx.actor, {
    arah: q.arah ? oneOf(q.arah, ['masuk', 'keluar'] as const, 'Arah surat') : undefined,
    tahun: int(q.tahun, 'Tahun', { required: false, min: 2000, max: 2100 }),
    bulan: int(q.bulan, 'Bulan', { required: false, min: 1, max: 12 }),
    from: dateStr(q.from, 'Dari tanggal', { required: false }),
    to: dateStr(q.to, 'Sampai tanggal', { required: false }),
    jenis: q.jenis?.slice(0, 60) || undefined,
    klasifikasi: q.klasifikasi?.slice(0, 30) || undefined,
    sifat: q.sifat?.slice(0, 20) || undefined,
    instansi: q.instansi?.slice(0, 120) || undefined,
    q: q.q?.slice(0, 100) || undefined,
  }, q);
}

/* ---------- Laporan ---------- */

export const REPORT_KINDS = ['surat-masuk', 'surat-keluar', 'disposisi', 'tindak-lanjut', 'kinerja'] as const;

export async function report(d: Deps, ctx: Ctx, jenisRaw: string, q: Record<string, string | undefined>) {
  if (!can.report(ctx.actor)) throw forbidden('Laporan tidak tersedia untuk peran Anda');
  const jenis = oneOf(jenisRaw, REPORT_KINDS, 'Jenis laporan');
  const year = new Date().getFullYear();
  const from = dateStr(q.from, 'Dari tanggal', { required: false }) || `${year}-01-01`;
  const to = dateStr(q.to, 'Sampai tanggal', { required: false }) || `${year}-12-31`;
  if (from > to) throw invalid('Tanggal awal tidak boleh setelah tanggal akhir');
  const tables = await d.uow.read.reportQueries.build(ctx.actor, jenis, from, to);
  const catatan = jenis === 'kinerja'
    ? 'Terlambat: surat selesai setelah batas waktu, atau belum selesai dan batas waktunya sudah lewat. Ketepatan = surat tidak terlambat dibagi jumlah surat. Batas waktu = batas disposisi terdekat, atau batas bawaan menurut prioritas bila belum ada disposisi.'
    : null;
  return { jenis, from, to, tables, catatan };
}

export async function statistics(d: Deps, ctx: Ctx, q: Record<string, string | undefined>) {
  const tahun = int(q.tahun, 'Tahun', { required: false, min: 2000, max: 2100 }) || new Date().getFullYear();
  return { tahun, ...(await d.uow.read.insightQueries.yearStats(ctx.actor, tahun)) };
}

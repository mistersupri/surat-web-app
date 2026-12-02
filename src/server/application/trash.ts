import { conflict, forbidden, notFound } from '@/domain/errors';
import { letterInAbilities } from '@/domain/letter-in';
import { letterOutAbilities } from '@/domain/letter-out';
import { can } from '@/domain/roles';
import { str } from '@/domain/validation';
import { auditFor, runBulk, type Ctx, type Deps } from './context';
import type { Arah } from './ports';
import { loadLetterIn, loadLetterOut } from './shared';

/**
 * Hapus surat dengan dua langkah. "Hapus" memindahkan surat ke tempat sampah (soft delete): hilang dari daftar, arsip,
 * pencarian, dan laporan, tetapi dokumen dan riwayatnya utuh dan dapat dipulihkan. "Hapus permanen" (admin) baru
 * benar-benar membuang data dan file.
 */
type Body = Record<string, unknown>;
const arahOf = (v: unknown): Arah => {
  if (v !== 'masuk' && v !== 'keluar') throw notFound();
  return v;
};
const requireTrash = (ctx: Ctx) => { if (!(can.manageIn(ctx.actor) || can.admin(ctx.actor))) throw forbidden('Tempat sampah dikelola Tata Usaha dan admin'); };

export function list(d: Deps, ctx: Ctx) {
  requireTrash(ctx);
  return d.uow.read.trash.list();
}

async function removeOne(d: Deps, ctx: Ctx, arah: Arah, id: number, alasan: string | null) {
  await d.uow.run(async (r) => {
    let agenda: string;
    if (arah === 'masuk') {
      const li = await loadLetterIn(r, ctx.actor, id);
      if (!letterInAbilities(ctx.actor, li, [], []).hapus) throw forbidden('Surat ini hanya dapat dihapus admin setelah diproses');
      agenda = li.no_agenda;
    } else {
      const lo = await loadLetterOut(r, ctx.actor, id);
      if (!letterOutAbilities(ctx.actor, lo).hapus) throw forbidden('Surat ini hanya dapat dihapus admin setelah diproses');
      agenda = lo.no_agenda;
    }
    await r.trash.softDelete(arah, id, ctx.actor.id, alasan);
    await r.journal.event({ letterInId: arah === 'masuk' ? id : null, letterOutId: arah === 'keluar' ? id : null, userId: ctx.actor.id, tipe: 'hapus', teks: `Surat dipindahkan ke tempat sampah${alasan ? `: ${alasan}` : ''}` });
    await auditFor(r, ctx, 'SURAT_DIHAPUS', arah === 'masuk' ? 'letter_in' : 'letter_out', id, { no_agenda: agenda, alasan });
  });
}

export const remove = (d: Deps, ctx: Ctx, arahRaw: unknown, id: number, b: Body) =>
  removeOne(d, ctx, arahOf(arahRaw), id, str(b.alasan, 'Alasan', { max: 300, required: false }));
export const removeMany = (d: Deps, ctx: Ctx, arahRaw: unknown, b: Body) => {
  const arah = arahOf(arahRaw);
  const alasan = str(b.alasan, 'Alasan', { max: 300, required: false });
  return runBulk(b.ids, (id) => removeOne(d, ctx, arah, id, alasan));
};

async function restoreOne(d: Deps, ctx: Ctx, arah: Arah, id: number) {
  requireTrash(ctx);
  await d.uow.run(async (r) => {
    const row = await r.trash.find(arah, id);
    if (!row) throw notFound();
    if (!row.deleted) throw conflict('Surat ini tidak ada di tempat sampah');
    await r.trash.restore(arah, id);
    await r.journal.event({ letterInId: arah === 'masuk' ? id : null, letterOutId: arah === 'keluar' ? id : null, userId: ctx.actor.id, tipe: 'pulih', teks: 'Surat dipulihkan dari tempat sampah' });
    await auditFor(r, ctx, 'SURAT_DIPULIHKAN', arah === 'masuk' ? 'letter_in' : 'letter_out', id, { no_agenda: row.no_agenda });
  });
}
export const restore = (d: Deps, ctx: Ctx, arahRaw: unknown, id: number) => restoreOne(d, ctx, arahOf(arahRaw), id);
export const restoreMany = (d: Deps, ctx: Ctx, arahRaw: unknown, b: Body) => {
  const arah = arahOf(arahRaw);
  return runBulk(b.ids, (id) => restoreOne(d, ctx, arah, id));
};

async function purgeOne(d: Deps, ctx: Ctx, arah: Arah, id: number) {
  if (!can.admin(ctx.actor)) throw forbidden('Hanya admin yang dapat menghapus permanen');
  const paths = await d.uow.run(async (r) => {
    const row = await r.trash.find(arah, id);
    if (!row) throw notFound();
    if (!row.deleted) throw conflict('Pindahkan surat ke tempat sampah dahulu sebelum menghapus permanen');
    const files = await r.trash.paths(arah, id);
    await r.trash.purge(arah, id);
    await auditFor(r, ctx, 'SURAT_DIHAPUS_PERMANEN', arah === 'masuk' ? 'letter_in' : 'letter_out', id, { no_agenda: row.no_agenda, berkas: files.length });
    return files;
  });
  // File dibuang sesudah data berhasil dihapus; yang gagal dibuang tidak membatalkan penghapusan.
  for (const p of paths) await d.files.remove(p).catch(() => {});
}
export const purge = (d: Deps, ctx: Ctx, arahRaw: unknown, id: number) => purgeOne(d, ctx, arahOf(arahRaw), id);
export const purgeMany = (d: Deps, ctx: Ctx, arahRaw: unknown, b: Body) => {
  const arah = arahOf(arahRaw);
  return runBulk(b.ids, (id) => purgeOne(d, ctx, arah, id));
};

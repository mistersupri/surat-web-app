import { conflict, forbidden, invalid, notFound } from '@/domain/errors';
import { can, type Permission } from '@/domain/roles';
import { isPermission, PERMISSION_GROUPS, PERMISSION_LIST, ROLE_CODE_RE } from '@/domain/permissions';
import { int, str } from '@/domain/validation';
import { auditFor, runBulk, type Ctx, type Deps } from './context';
import type { Repos } from './ports';

/**
 * Peran dan izin. Peran adalah kumpulan izin (ceklis) yang diberi nama: admin dapat mengubah izinnya atau membuat peran baru.
 * Seorang pengguna boleh memegang beberapa peran; izinnya digabung. Peran Admin Sistem terkunci (selalu semua izin).
 */
type Body = Record<string, unknown>;
const requireAdmin = (ctx: Ctx) => { if (!can.admin(ctx.actor)) throw forbidden('Hanya admin yang dapat mengatur peran'); };

/** Daftar izin dari isian: setiap butir harus izin yang dikenal. */
function izinList(v: unknown): Permission[] {
  if (!Array.isArray(v)) throw invalid('Izin harus berupa daftar');
  const out = [...new Set(v.map(String))];
  const bad = out.find((p) => !isPermission(p));
  if (bad) throw invalid(`Izin "${bad}" tidak dikenal`);
  return out as Permission[];
}

/** Kode dari nama: huruf kecil dan strip; diberi angka bila sudah dipakai. */
async function kodeFrom(r: Repos, nama: string) {
  const base = nama.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 28) || 'peran';
  let kode = /^[a-z]/.test(base) ? base : `p-${base}`;
  for (let i = 2; await r.roles.kodeExists(kode); i++) kode = `${kode.replace(/-\d+$/, '')}-${i}`;
  if (!ROLE_CODE_RE.test(kode)) throw invalid('Nama peran tidak dapat dijadikan kode. Pakai huruf dan angka');
  return kode;
}

/** Setelah perubahan izin atau peran, harus tetap ada akun aktif yang memegang izin admin. */
export async function ensureAdminRemains(r: Repos) {
  if ((await r.users.countActiveWithPermission('admin')) < 1) throw invalid('Harus ada minimal satu akun aktif yang dapat mengelola sistem');
}

export async function list(d: Deps, ctx: Ctx) {
  requireAdmin(ctx);
  const roles = await d.uow.read.roles.list();
  const peran = await Promise.all(roles.map(async (r) => ({ ...r, anggota_daftar: await d.uow.read.roles.members(r.id) })));
  return { katalog: PERMISSION_LIST, kelompok: PERMISSION_GROUPS, peran };
}

export async function create(d: Deps, ctx: Ctx, b: Body) {
  requireAdmin(ctx);
  const nama = str(b.nama, 'Nama peran', { max: 60 });
  const ringkas = str(b.ringkas, 'Keterangan', { max: 300, required: false }) || '';
  const izin = izinList(b.izin ?? []);
  return d.uow.run(async (r) => {
    if (await r.roles.namaExists(nama)) throw conflict('Sudah ada peran dengan nama itu');
    const kode = await kodeFrom(r, nama);
    const id = await r.roles.insert({ kode, nama, ringkas, izin });
    await auditFor(r, ctx, 'PERAN_DIBUAT', 'peran', id, { nama, izin });
    return { id, kode };
  });
}

export async function update(d: Deps, ctx: Ctx, id: number, b: Body) {
  requireAdmin(ctx);
  const nama = str(b.nama, 'Nama peran', { max: 60 });
  const ringkas = str(b.ringkas, 'Keterangan', { max: 300, required: false }) || '';
  const izin = izinList(b.izin ?? []);
  await d.uow.run(async (r) => {
    const cur = await r.roles.byId(id);
    if (!cur) throw notFound('Peran tidak ditemukan');
    if (cur.terkunci) throw forbidden('Peran Admin Sistem tidak dapat diubah: selalu memegang semua izin');
    if (await r.roles.namaExists(nama, id)) throw conflict('Sudah ada peran dengan nama itu');
    await r.roles.update(id, { nama, ringkas, izin });
    await ensureAdminRemains(r);
    const tambah = izin.filter((p) => !cur.izin.includes(p));
    const cabut = cur.izin.filter((p) => !izin.includes(p));
    await auditFor(r, ctx, 'PERAN_DIUBAH', 'peran', id, { nama, tambah, cabut });
  });
}

export async function remove(d: Deps, ctx: Ctx, id: number) {
  requireAdmin(ctx);
  await d.uow.run(async (r) => {
    const cur = await r.roles.byId(id);
    if (!cur) throw notFound('Peran tidak ditemukan');
    if (cur.terkunci) throw forbidden('Peran Admin Sistem tidak dapat dihapus');
    const dipakai = await r.roles.usage(id);
    if (dipakai) throw conflict(`Peran ${cur.nama} masih dipegang ${dipakai} pengguna. Cabut dari mereka dahulu, atau ubah izinnya saja`);
    await r.roles.remove(id);
    await auditFor(r, ctx, 'PERAN_DIHAPUS', 'peran', id, { nama: cur.nama });
  });
}

/** Tambah atau cabut satu peran untuk banyak pengguna: { role_id, ids, aksi: 'tambah' | 'cabut' }. Yang gagal dilaporkan tanpa membatalkan yang lain. */
export function assign(d: Deps, ctx: Ctx, b: Body) {
  requireAdmin(ctx);
  const roleId = int(b.role_id, 'Peran');
  const cabut = b.aksi === 'cabut';
  return runBulk(b.ids, (id) => d.uow.run(async (r) => {
    const role = await r.roles.byId(roleId);
    if (!role) throw notFound('Peran tidak ditemukan');
    const nama = await r.users.name(id);
    if (!nama) throw notFound('Pengguna tidak ditemukan');
    if (id === ctx.actor.id) throw invalid('Anda tidak dapat mengubah peran akun sendiri');
    const sudah = (await r.users.rolesOf(id)).some((x) => x.kode === role.kode);
    if (cabut ? !sudah : sudah) return;
    if (cabut) await r.roles.revoke(roleId, id); else await r.roles.grant(roleId, id);
    if (cabut) await ensureAdminRemains(r);
    await auditFor(r, ctx, cabut ? 'PERAN_DICABUT' : 'PERAN_DITAMBAH', 'user', id, { peran: role.nama, nama });
  }));
}

import { conflict, forbidden, invalid, notFound } from '@/domain/errors';
import { AUDIT_GROUPS, auditEntitas, auditGroupOf, auditLabel } from '@/domain/audit';
import { checkPolaNomor } from '@/domain/letter-out';
import { can, foldRoles } from '@/domain/roles';
import { csvList, dateStr, int, oneOf, str } from '@/domain/validation';
import { withBrandingDefaults, type Branding } from '@/domain/branding';
import { auditFor, runBulk, runRows, type Ctx, type Deps } from './context';
import type { IncomingFile, Repos } from './ports';
import { ensureAdminRemains } from './roles';

type Body = Record<string, unknown>;
const requireAdmin = (ctx: Ctx) => { if (!can.admin(ctx.actor)) throw forbidden(); };

/* ---------- Pengguna ---------- */

export const userOptions = (d: Deps) => d.uow.read.users.options();

const userFilter = (q: Record<string, string | undefined>) => ({
  roles: csvList(q.role), unit: int(q.unit, 'Unit', { required: false }), aktif: q.aktif === '1' ? true : q.aktif === '0' ? false : null, q: q.q?.slice(0, 80),
});

export function listUsers(d: Deps, ctx: Ctx, q: Record<string, string | undefined>) {
  requireAdmin(ctx);
  return d.uow.read.users.list(userFilter(q), q);
}
export function userIds(d: Deps, ctx: Ctx, q: Record<string, string | undefined>) {
  requireAdmin(ctx);
  return d.uow.read.users.ids(userFilter(q));
}

function userBody(b: Body, creating: boolean) {
  const out = {
    nama: str(b.nama, 'Nama', { max: 120 }),
    nip: str(b.nip, 'NIP', { max: 30, required: false }),
    pangkat: str(b.pangkat, 'Pangkat', { max: 60, required: false }),
    jabatan: str(b.jabatan, 'Jabatan', { max: 120, required: false }),
    email: str(b.email, 'Email', { max: 160, required: false }),
    unit_id: int(b.unit_id, 'Unit kerja', { required: false }),
    username: creating ? str(b.username, 'Nama pengguna', { max: 40 }).toLowerCase() : '',
  };
  if (creating && !/^[a-z0-9._-]+$/.test(out.username)) throw invalid('Nama pengguna hanya boleh huruf kecil, angka, titik, garis bawah, atau strip');
  if (out.email && !/^\S+@\S+\.\S+$/.test(out.email)) throw invalid('Format email tidak valid');
  return out;
}

/**
 * Peran seorang pengguna dari isian: `role_ids` (angka), atau `roles` / `role` berisi kode atau nama peran
 * (daftar, atau teks dipisah koma/titik koma). Minimal satu, dan semuanya harus ada.
 */
async function resolveRoleIds(r: Repos, b: Body): Promise<number[]> {
  const ids = new Set<number>();
  if (Array.isArray(b.role_ids)) {
    for (const v of b.role_ids) {
      const n = Number(v);
      if (!Number.isInteger(n)) throw invalid('Peran tidak valid');
      ids.add(n);
    }
  } else {
    const raw = b.roles ?? b.role;
    const names = (Array.isArray(raw) ? raw.map(String) : String(raw ?? '').split(/[,;|]/)).map((x) => x.trim()).filter(Boolean);
    const all = await r.roles.list();
    for (const n of names) {
      const hit = all.find((x) => x.kode === n.toLowerCase() || x.nama.toLowerCase() === n.toLowerCase());
      if (!hit) throw invalid(`Peran "${n}" tidak dikenal. Pakai salah satu: ${all.map((x) => x.nama).join(', ')}`);
      ids.add(hit.id);
    }
  }
  if (!ids.size) throw invalid('Pilih minimal satu peran');
  const found = await r.roles.byIds([...ids]);
  if (found.length !== ids.size) throw invalid('Ada peran yang tidak ditemukan');
  return [...ids];
}

const password = (v: unknown, name: string) => {
  const pw = str(v, name, { max: 200 });
  if (pw.length < 8) throw invalid('Kata sandi minimal 8 karakter');
  return pw;
};

/** Pengguna hanya boleh berada di unit kerja kantor sendiri, bukan unit instansi lain. */
const UNIT_PENGGUNA = 'Unit kerja pengguna harus unit kantor sendiri yang masih dipakai';

export async function createUser(d: Deps, ctx: Ctx, b: Body) {
  requireAdmin(ctx);
  const data = userBody(b, true);
  const hash = await d.passwords.hash(password(b.password, 'Kata sandi awal'));
  return d.uow.run(async (r) => {
    if (await r.users.usernameExists(data.username)) throw invalid('Nama pengguna sudah dipakai');
    if (data.unit_id && !(await r.units.isActive(data.unit_id))) throw invalid(UNIT_PENGGUNA);
    const roleIds = await resolveRoleIds(r, b);
    const id = await r.users.insert({ ...data, role_ids: roleIds, password_hash: hash });
    await auditFor(r, ctx, 'USER_DIBUAT', 'user', id, { username: data.username, peran: (await r.users.rolesOf(id)).map((x) => x.nama) });
    return { id };
  });
}

export async function updateUser(d: Deps, ctx: Ctx, id: number, b: Body) {
  requireAdmin(ctx);
  const data = userBody(b, false);
  const aktif = b.aktif !== false;
  if (id === ctx.actor.id && !aktif) throw invalid('Anda tidak dapat menonaktifkan akun sendiri');
  const hash = b.password ? await d.passwords.hash(password(b.password, 'Kata sandi')) : null;
  await d.uow.run(async (r) => {
    if (data.unit_id && !(await r.units.isInternal(data.unit_id))) throw invalid(UNIT_PENGGUNA);
    const roleIds = await resolveRoleIds(r, b);
    if (id === ctx.actor.id && !can.admin(foldRoles(await r.roles.byIds(roleIds)))) throw invalid('Anda tidak dapat melepas izin admin dari akun sendiri');
    if (!(await r.users.update(id, { ...data, aktif }))) throw notFound();
    await r.users.setRoles(id, roleIds);
    await ensureAdminRemains(r);
    if (!aktif) await r.sessions.deleteForUser(id);
    if (hash) {
      await r.users.setPasswordHash(id, hash);
      await r.sessions.deleteForUser(id);
    }
    await auditFor(r, ctx, 'USER_DIUBAH', 'user', id, { peran: (await r.users.rolesOf(id)).map((x) => x.nama), aktif, resetPassword: Boolean(hash) });
  });
}

export function setUsersActive(d: Deps, ctx: Ctx, b: Body) {
  requireAdmin(ctx);
  const aktif = Boolean(b.aktif);
  return runBulk(b.ids, (id) => d.uow.run(async (r) => {
    if (id === ctx.actor.id) throw invalid('Anda tidak dapat menonaktifkan akun sendiri');
    if (!(await r.users.setActive(id, aktif))) throw notFound();
    if (!aktif) await r.sessions.deleteForUser(id);
    if (!aktif) await ensureAdminRemains(r);
    await auditFor(r, ctx, aktif ? 'USER_DIAKTIFKAN' : 'USER_DINONAKTIFKAN', 'user', id, { massal: true });
  }));
}

async function removeUserOne(d: Deps, ctx: Ctx, id: number) {
  if (id === ctx.actor.id) throw invalid('Anda tidak dapat menghapus akun sendiri');
  await d.uow.run(async (r) => {
    const nama = await r.users.name(id);
    if (!nama) throw notFound();
    const hasil = await r.users.remove(id);
    if (hasil === 'dipakai') throw conflict(`${nama} sudah punya riwayat (surat, disposisi, tugas, atau catatan kegiatan). Nonaktifkan akunnya saja`);
    if (hasil === 'tidak_ada') throw notFound();
    await auditFor(r, ctx, 'USER_DIHAPUS', 'user', id, { nama });
  });
}
export function removeUser(d: Deps, ctx: Ctx, id: number) { requireAdmin(ctx); return removeUserOne(d, ctx, id); }
export function removeUsers(d: Deps, ctx: Ctx, b: Body) { requireAdmin(ctx); return runBulk(b.ids, (id) => removeUserOne(d, ctx, id)); }

/** Impor pengguna. Kolom: nama_pengguna, nama, peran (kode atau nama peran; beberapa dipisah koma), kode_unit, jabatan, nip, email, kata_sandi_awal. */
export function importUsers(d: Deps, ctx: Ctx, rows: Record<string, string>[]) {
  requireAdmin(ctx);
  return runRows(rows, async (x) => {
    const unitId = x.kode_unit ? await d.uow.read.units.idByCode(x.kode_unit.toUpperCase()) : null;
    if (x.kode_unit && !unitId) throw invalid(`Kode unit "${x.kode_unit}" tidak ditemukan`);
    return createUser(d, ctx, { username: x.nama_pengguna || x.username, nama: x.nama, roles: x.peran || x.role, unit_id: unitId, jabatan: x.jabatan, nip: x.nip, email: x.email, password: x.kata_sandi_awal || x.kata_sandi || x.password });
  });
}

export async function exportUsers(d: Deps, ctx: Ctx, q: Record<string, string | undefined>) {
  requireAdmin(ctx);
  // Daftar pengguna dibaca per 100 (batas halaman) sampai habis.
  const items: Record<string, unknown>[] = [];
  for (let page = 1; page <= 100; page++) {
    const p = await d.uow.read.users.list(userFilter(q), { ...q, page: String(page), pageSize: '100' });
    items.push(...(p.items as Record<string, unknown>[]));
    if (items.length >= p.total || p.items.length === 0) break;
  }
  return { columns: ['Nama pengguna', 'Nama', 'Peran', 'Unit kerja', 'Jabatan', 'NIP', 'Email', 'Aktif'], rows: items.map((u: Record<string, unknown>) => [u.username, u.nama, ((u.roles as { nama: string }[]) || []).map((x) => x.nama).join(', '), u.unit_nama, u.jabatan, u.nip, u.email, u.aktif ? 'Ya' : 'Tidak']) };
}

/* ---------- Unit kerja ---------- */

/** Unit kerja, opsional untuk satu instansi. Unit kantor sendiri dipakai untuk pengguna dan disposisi. */
export const listUnits = (d: Deps, q: Record<string, string | undefined> = {}) =>
  d.uow.read.units.list(int(q.instansi, 'Instansi', { required: false }));

/** Kode unik dari singkatan nama, bila admin tidak mengisinya (unit instansi lain jarang perlu kode). */
async function autoKode(r: Repos, nama: string) {
  const base = (nama.match(/[A-Za-z0-9]+/g) || ['UNIT']).map((w) => w[0]).join('').toUpperCase().slice(0, 8) || 'UNIT';
  for (let i = 0; i < 200; i++) {
    const k = i ? `${base}${i + 1}` : base;
    if (!(await r.units.codeExists(k))) return k;
  }
  throw invalid('Isi kode unit secara manual');
}

/** Instansi pemilik unit; kosong = instansi kantor sendiri. */
async function unitInstansi(r: Repos, raw: unknown) {
  const id = int(raw, 'Instansi', { required: false });
  if (id) {
    if (!(await r.instansi.find(id))) throw invalid('Instansi tidak ditemukan');
    return id;
  }
  const inst = (await r.settings.get<Record<string, string>>('instansi')) || {};
  return r.instansi.ensureOwn(inst.nama || 'Kantor', inst.alamat || null);
}

export async function createUnit(d: Deps, ctx: Ctx, b: Body) {
  if (!can.manageIn(ctx.actor)) throw forbidden();
  const nama = str(b.nama, 'Nama unit', { max: 160 });
  const kodeRaw = str(b.kode, 'Kode unit', { max: 20, required: false })?.toUpperCase() || null;
  return d.uow.run(async (r) => {
    const instansiId = await unitInstansi(r, b.instansi_id);
    const own = (await r.instansi.find(instansiId))?.milik_sendiri;
    // Pengguna dan disposisi hanya ke unit kantor sendiri; mengelolanya tetap tugas admin.
    if (own && !can.admin(ctx.actor)) throw forbidden('Hanya admin yang dapat menambah unit kerja kantor sendiri');
    if (await r.units.idByName(instansiId, nama)) throw invalid(`Unit "${nama}" sudah ada pada instansi ini`);
    if (kodeRaw && await r.units.codeExists(kodeRaw)) throw invalid('Kode unit sudah dipakai');
    const kode = kodeRaw || await autoKode(r, nama);
    const id = await r.units.insert(nama, kode, instansiId);
    await auditFor(r, ctx, 'UNIT_DIBUAT', 'unit', id, { nama, kode, instansi_id: instansiId });
    return { id };
  });
}

export async function updateUnit(d: Deps, ctx: Ctx, id: number, b: Body) {
  requireAdmin(ctx);
  const nama = str(b.nama, 'Nama unit', { max: 160 });
  const aktif = b.aktif !== false;
  await d.uow.run(async (r) => {
    const instansiId = await unitInstansi(r, b.instansi_id);
    const other = await r.units.idByName(instansiId, nama);
    if (other && other !== id) throw invalid(`Unit "${nama}" sudah ada pada instansi ini`);
    if (!(await r.units.update(id, nama, aktif, instansiId))) throw notFound();
    await auditFor(r, ctx, 'UNIT_DIUBAH', 'unit', id, { nama, aktif, instansi_id: instansiId });
  });
}

export async function removeUnit(d: Deps, ctx: Ctx, id: number) {
  requireAdmin(ctx);
  await d.uow.run(async (r) => {
    const u = await r.units.usage(id);
    const nama = await r.units.name(id);
    if (!nama) throw notFound();
    if (u.pengguna > 0) throw conflict(`Unit "${nama}" masih punya ${u.pengguna} pengguna aktif. Pindahkan penggunanya ke unit lain dahulu, atau tandai tidak dipakai`);
    if (u.surat > 0) throw conflict(`Unit "${nama}" tercatat pada ${u.surat} surat. Tandai tidak dipakai saja agar surat lama tetap utuh`);
    // Pengguna yang sudah dinonaktifkan tidak menghalangi: mereka dilepas dari unit (riwayat suratnya tidak berubah).
    if (u.nonaktif > 0) await r.units.detachInactiveUsers(id);
    const hasil = await r.units.remove(id);
    if (hasil === 'dipakai') throw conflict(`Unit "${nama}" masih dipakai disposisi. Tandai tidak dipakai saja`);
    if (hasil === 'tidak_ada') throw notFound();
    await auditFor(r, ctx, 'UNIT_DIHAPUS', 'unit', id, { nama, pengguna_nonaktif_dilepas: u.nonaktif });
  });
}

/** Impor kolom: Instansi (kosong = kantor sendiri), Nama, Kode (opsional). Instansi yang belum ada dibuat. */
export function importUnits(d: Deps, ctx: Ctx, rows: Record<string, string>[]) {
  if (!can.manageIn(ctx.actor)) throw forbidden();
  return runRows(rows, async (x) => {
    const namaInstansi = (x.instansi || x.nama_instansi || '').trim();
    let instansiId: number | null = null;
    if (namaInstansi) {
      instansiId = await d.uow.run(async (r) => (await r.instansi.idByName(namaInstansi))
        ?? r.instansi.insert({ nama: namaInstansi.slice(0, 200), singkatan: null, alamat: null, telepon: null, email: null }));
    }
    return createUnit(d, ctx, { kode: x.kode || x.kode_unit, nama: x.nama || x.nama_unit || x.unit_kerja, instansi_id: instansiId });
  });
}

export async function exportUnits(d: Deps, ctx: Ctx) {
  requireAdmin(ctx);
  const rows = await d.uow.read.units.list() as Record<string, unknown>[];
  return { columns: ['Instansi', 'Kode', 'Nama', 'Pengguna aktif', 'Aktif'], rows: rows.map((u) => [u.instansi_nama, u.kode, u.nama, u.jumlah_pengguna, u.aktif ? 'Ya' : 'Tidak']) };
}

/* ---------- Pengaturan ---------- */

const SETTING_KEYS = ['instansi', 'penomoran', 'sla', 'tampilan'] as const;

/** Hanya pengaturan umum. Kredensial (Google) dan status pekerjaan latar tidak pernah dikirim lewat sini. */
export async function settings(d: Deps) {
  const all = await d.uow.read.settings.all();
  return Object.fromEntries(SETTING_KEYS.filter((k) => k in all).map((k) => [k, all[k]]));
}

export async function saveSetting(d: Deps, ctx: Ctx, keyRaw: string, b: Body) {
  requireAdmin(ctx);
  const key = oneOf(keyRaw, SETTING_KEYS, 'Pengaturan');
  let value: Record<string, unknown>;
  if (key === 'instansi') {
    value = {
      nama: str(b.nama, 'Nama instansi', { max: 160 }),
      alamat: str(b.alamat, 'Alamat', { max: 300, required: false }) || '',
      kota: str(b.kota, 'Kota', { max: 60 }),
      kode_unit: str(b.kode_unit, 'Kode unit pada nomor surat', { max: 30 }),
    };
  } else if (key === 'penomoran') {
    const cek = checkPolaNomor(str(b.format, 'Pola nomor', { max: 120 }));
    if (cek.error) throw invalid(cek.error);
    // {kode} (nama lama) disimpan sebagai {klasifikasi}.
    value = { format: cek.format, kode_default: str(b.kode_default, 'Kode klasifikasi bawaan', { max: 20 }), digits: int(b.digits, 'Jumlah digit', { min: 1, max: 8 }) };
  } else if (key === 'tampilan') {
    const cur = withBrandingDefaults(await d.uow.read.settings.get<Branding>('tampilan'));
    value = {
      ...cur,
      nama: str(b.nama, 'Nama aplikasi', { max: 60 }),
      tagline: str(b.tagline, 'Keterangan singkat', { max: 80, required: false }) || '',
      judul_tab: str(b.judul_tab, 'Judul di tab peramban', { max: 70 }),
      deskripsi: str(b.deskripsi, 'Deskripsi', { max: 200, required: false }) || '',
    };
  } else {
    value = Object.fromEntries(['Rendah', 'Normal', 'Tinggi', 'Mendesak'].map((k) => [k, int(b[k], `Batas hari ${k}`, { min: 1, max: 60 })]));
  }
  await d.uow.run(async (r) => {
    await r.settings.set(key, value);
    await auditFor(r, ctx, 'PENGATURAN_DIUBAH', 'setting', key, value);
  });
}

/* ---------- Ikon aplikasi ---------- */

const ICON_TYPES: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg' };

export const branding = async (d: Deps) => withBrandingDefaults(await d.uow.read.settings.get<Branding>('tampilan'));

/** Ikon PNG atau JPG, persegi, maks 512 KB. Dipakai sebagai favicon dan tanda di menu samping. */
export async function saveBrandIcon(d: Deps, ctx: Ctx, file: IncomingFile | null) {
  requireAdmin(ctx);
  if (!file) throw invalid('Pilih file ikon');
  const ext = d.files.validate(file);
  if (!ICON_TYPES[ext]) throw invalid('Ikon harus berformat PNG atau JPG');
  if (file.buffer.length > 512 * 1024) throw invalid('Ikon maksimal 512 KB');
  const path = await d.files.save(file.buffer, ext);
  const cur = await branding(d);
  const value = { ...cur, ikon: path, ikon_versi: (cur.ikon_versi || 0) + 1 };
  await d.uow.run(async (r) => {
    await r.settings.set('tampilan', value);
    await auditFor(r, ctx, 'PENGATURAN_DIUBAH', 'setting', 'tampilan', { ikon: 'diganti' });
  });
}

export async function removeBrandIcon(d: Deps, ctx: Ctx) {
  requireAdmin(ctx);
  const cur = await branding(d);
  await d.uow.run(async (r) => {
    await r.settings.set('tampilan', { ...cur, ikon: null, ikon_versi: (cur.ikon_versi || 0) + 1 });
    await auditFor(r, ctx, 'PENGATURAN_DIUBAH', 'setting', 'tampilan', { ikon: 'dihapus' });
  });
}

export async function brandIcon(d: Deps) {
  const b = await branding(d);
  if (!b.ikon) throw notFound('Ikon belum diatur');
  const ext = b.ikon.split('.').pop()!.toLowerCase();
  return { body: await d.files.read(b.ikon), mime: ICON_TYPES[ext] || 'application/octet-stream' };
}

/* ---------- Audit log (baca saja) ---------- */

function auditFilter(q: Record<string, string | undefined>, limit: number, offset: number) {
  const grup = AUDIT_GROUPS.find((g) => g.kode === q.kelompok);
  if (q.kelompok && !grup) throw invalid('Kelompok kegiatan tidak dikenal');
  return {
    limit, offset,
    aksi: q.aksi || null,
    pola: grup?.pola ?? [],
    user: int(q.user, 'user', { required: false }),
    q: q.q ? q.q.slice(0, 80) : null,
    from: dateStr(q.dari || null, 'Tanggal awal', { required: false }),
    to: dateStr(q.sampai || null, 'Tanggal akhir', { required: false }),
  };
}

export function auditLog(d: Deps, ctx: Ctx, q: Record<string, string | undefined>) {
  if (!can.audit(ctx.actor)) throw forbidden();
  return d.uow.read.journal.auditPage(auditFilter(q, Math.min(int(q.limit, 'limit', { required: false, min: 1, max: 200 }) || 50, 200), int(q.offset, 'offset', { required: false, min: 0 }) || 0));
}

/** Ekspor catatan kegiatan sesuai saringan (paling banyak 5.000 baris terbaru). */
export async function exportAudit(d: Deps, ctx: Ctx, q: Record<string, string | undefined>) {
  if (!can.audit(ctx.actor)) throw forbidden();
  const { items } = await d.uow.read.journal.auditPage(auditFilter(q, 5000, 0));
  return {
    columns: ['Waktu', 'Pelaku', 'Kelompok', 'Kegiatan', 'Kode kegiatan', 'Data', 'Nomor data', 'Alamat IP', 'Rincian'],
    rows: items.map((e) => [e.created_at, e.user_nama || 'Sistem', auditGroupOf(String(e.aksi))?.label ?? '', auditLabel(String(e.aksi)), e.aksi, auditEntitas(e.entitas as string | null), e.entitas_id, e.ip, e.detail && Object.keys(e.detail as object).length ? JSON.stringify(e.detail) : '']),
  };
}

/* ---------- Notifikasi ---------- */

export function notifications(d: Deps, ctx: Ctx, q: Record<string, string | undefined>) {
  const pageSize = Math.min(Math.max(parseInt(q.pageSize || '', 10) || 20, 1), 100);
  const page = Math.max(parseInt(q.page || '', 10) || 1, 1);
  return d.uow.read.journal.notifications(ctx.actor.id, { page, pageSize, unreadOnly: q.belum === '1' });
}

export async function markRead(d: Deps, ctx: Ctx, b: Body) {
  const ids = b.all ? 'all' : Array.isArray(b.ids) ? b.ids.map(Number).filter(Number.isInteger) : [];
  await d.uow.run((r) => r.journal.markRead(ctx.actor.id, ids));
}

export const markReadMany = (d: Deps, ctx: Ctx, b: Body) =>
  runBulk(b.ids, (id) => d.uow.run((r) => r.journal.markRead(ctx.actor.id, [id])));

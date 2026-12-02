import { foldRoles, type Actor, type Permission, type RoleRow } from '@/domain/roles';
import type { RolesRepo, SessionsRepo, SettingsRepo, UnitsRepo, UsersRepo } from '@/server/application/ports';
import { tryDelete, type Db } from '../db/client';
import { pageParams, Where } from '../db/visibility';

const ACTOR_COLS = 'u.id,u.username,u.nama,u.nip,u.jabatan,u.unit_id,u.email,un.nama AS unit_nama';
/** Peran seorang pengguna (kolom `u`) sebagai JSON, untuk menghitung peran dan izinnya di sisi aplikasi. */
const ROLE_ROWS = `COALESCE((SELECT json_agg(json_build_object('kode',r.kode,'nama',r.nama,'izin',r.izin,'terkunci',r.terkunci) ORDER BY lower(r.nama))
                               FROM user_roles ur JOIN roles r ON r.id=ur.role_id WHERE ur.user_id=u.id), '[]'::json) AS role_rows`;
/** Pengguna `u` memegang salah satu izin $n (peran terkunci memegang semua izin). */
const holdsAny = (param: string, withLocked = true) => `EXISTS (SELECT 1 FROM user_roles ur JOIN roles r ON r.id=ur.role_id WHERE ur.user_id=u.id AND (${withLocked ? 'r.terkunci OR ' : ''}r.izin && ${param}::text[]))`;

type WithRoles<T> = Omit<T, 'role_rows'> & { role_rows: RoleRow[] };
/** Baris dengan role_rows menjadi baris dengan `roles` dan `permissions`. */
function withPerms<T extends { role_rows: RoleRow[] }>(row: T) {
  const { role_rows, ...rest } = row;
  return { ...rest, ...foldRoles(role_rows) };
}

export const usersRepo = (db: Db): UsersRepo => ({
  async findForLogin(username) {
    const row = await db.one<WithRoles<Record<string, unknown>>>(`SELECT ${ACTOR_COLS},${ROLE_ROWS},u.aktif,u.password_hash FROM users u LEFT JOIN units un ON un.id=u.unit_id WHERE u.username=$1`, [username]);
    return row ? (withPerms(row as never) as never) : null;
  },
  passwordHash: async (id) => (await db.one<{ password_hash: string }>('SELECT password_hash FROM users WHERE id=$1', [id]))?.password_hash ?? null,
  setPasswordHash: async (id, hash) => { await db.q('UPDATE users SET password_hash=$1 WHERE id=$2', [hash, id]); },
  name: async (id) => (await db.one<{ nama: string }>('SELECT nama FROM users WHERE id=$1', [id]))?.nama ?? null,
  unitId: async (id) => (await db.one<{ unit_id: number | null }>('SELECT unit_id FROM users WHERE id=$1', [id]))?.unit_id ?? null,
  signer: (id) => db.one('SELECT nama,jabatan,nip,pangkat FROM users WHERE id=$1', [id]),
  isActive: async (id) => Boolean(await db.one('SELECT 1 FROM users WHERE id=$1 AND aktif', [id])),
  isSigner: async (id) => Boolean(await db.one(`SELECT 1 FROM users u WHERE u.id=$1 AND u.aktif AND ${holdsAny(`ARRAY['keluar.penandatangan']`)}`, [id])),
  activeIdsByPermission: async (izin) => (await db.all<{ id: number }>(`SELECT u.id FROM users u WHERE u.aktif AND ${holdsAny('$1', false)}`, [izin])).map((u) => u.id),
  async unitRecipients(unitId) {
    const heads = await db.all<{ id: number }>(`SELECT u.id FROM users u WHERE u.unit_id=$1 AND u.aktif AND ${holdsAny(`ARRAY['unit.kepala']`, false)}`, [unitId]);
    if (heads.length) return heads.map((x) => x.id);
    return (await db.all<{ id: number }>('SELECT id FROM users WHERE unit_id=$1 AND aktif', [unitId])).map((x) => x.id);
  },
  async byUsernames(names) {
    const rows = await db.all<{ id: number; unit_id: number | null; role_rows: RoleRow[] }>(`SELECT u.id,u.unit_id,${ROLE_ROWS} FROM users u WHERE u.username = ANY($1) AND u.aktif`, [names]);
    return rows.map((r) => ({ id: r.id, unit_id: r.unit_id, permissions: foldRoles(r.role_rows).permissions }));
  },
  async options() {
    const rows = await db.all<{ role_rows: RoleRow[] }>(`SELECT u.id,u.username,u.nama,u.jabatan,u.unit_id,u.nip,u.pangkat,un.nama AS unit_nama,${ROLE_ROWS}
                           FROM users u LEFT JOIN units un ON un.id=u.unit_id WHERE u.aktif ORDER BY u.nama`);
    return rows.map((r) => withPerms(r)) as never;
  },
  async list(f, q) {
    const w = userWhere(f);
    const pg = pageParams(q, { sorts: { nama: 'u.nama', username: 'u.username', role: `(SELECT min(lower(r.nama)) FROM user_roles ur JOIN roles r ON r.id=ur.role_id WHERE ur.user_id=u.id)`, unit: 'un.nama' }, defaultSort: 'nama', defaultDir: 'asc' });
    const from = `FROM users u LEFT JOIN units un ON un.id=u.unit_id WHERE ${w.sql}`;
    const items = await db.all(`SELECT u.id,u.username,u.nama,u.nip,u.pangkat,u.jabatan,u.email,u.unit_id,u.aktif,un.nama AS unit_nama,
                                       COALESCE((SELECT json_agg(json_build_object('id',r.id,'kode',r.kode,'nama',r.nama) ORDER BY lower(r.nama)) FROM user_roles ur JOIN roles r ON r.id=ur.role_id WHERE ur.user_id=u.id), '[]'::json) AS roles ${from}
                                ORDER BY u.aktif DESC, ${pg.orderBy} LIMIT ${pg.limit} OFFSET ${pg.offset}`, w.params);
    const total = (await db.one<{ n: number }>(`SELECT count(*) AS n ${from}`, w.params))!.n;
    return { items: items as never, total, page: pg.page, pageSize: pg.pageSize };
  },
  async ids(f) {
    const w = userWhere(f);
    const from = `FROM users u WHERE ${w.sql}`;
    const total = (await db.one<{ n: number }>(`SELECT count(*) AS n ${from}`, w.params))!.n;
    const ids = (await db.all<{ id: number }>(`SELECT u.id ${from} ORDER BY u.id LIMIT 500`, w.params)).map((x) => x.id);
    return { ids, total, terpotong: total > ids.length };
  },
  usernameExists: async (username) => Boolean(await db.one('SELECT 1 FROM users WHERE username=$1', [username])),
  async insert(u) {
    const id = (await db.one<{ id: number }>(
      `INSERT INTO users(username,nama,nip,pangkat,jabatan,email,unit_id,password_hash) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
      [u.username, u.nama, u.nip, u.pangkat, u.jabatan, u.email, u.unit_id, u.password_hash],
    ))!.id;
    await usersRepo(db).setRoles(id, u.role_ids);
    return id;
  },
  update: async (id, u) => Boolean(await db.one(
    'UPDATE users SET nama=$1,nip=$2,pangkat=$3,jabatan=$4,email=$5,unit_id=$6,aktif=$7 WHERE id=$8 RETURNING id',
    [u.nama, u.nip, u.pangkat, u.jabatan, u.email, u.unit_id, u.aktif, id],
  )),
  setActive: async (id, aktif) => Boolean(await db.one('UPDATE users SET aktif=$1 WHERE id=$2 RETURNING id', [aktif, id])),
  async setRoles(id, roleIds) {
    await db.q('DELETE FROM user_roles WHERE user_id=$1 AND NOT (role_id = ANY($2::int[]))', [id, roleIds]);
    if (roleIds.length) await db.q('INSERT INTO user_roles(user_id, role_id) SELECT $1, x FROM unnest($2::int[]) AS x ON CONFLICT DO NOTHING', [id, roleIds]);
  },
  rolesOf: (id) => db.all('SELECT r.kode, r.nama FROM user_roles ur JOIN roles r ON r.id=ur.role_id WHERE ur.user_id=$1 ORDER BY lower(r.nama)', [id]),
  countActiveWithPermission: async (izin, except) => (await db.one<{ n: number }>(
    `SELECT count(*)::int AS n FROM users u WHERE u.aktif AND ($2::int IS NULL OR u.id <> $2) AND ${holdsAny('$1')}`, [[izin as Permission], except ?? null]))!.n,
  remove: (id) => tryDelete(db, 'DELETE FROM users WHERE id=$1', [id]),
  count: async () => (await db.one<{ n: number }>('SELECT count(*) AS n FROM users'))!.n,
  idByUsername: async (username) => (await db.one<{ id: number }>('SELECT id FROM users WHERE username=$1', [username]))?.id ?? null,
});

const ROLE_SELECT = `SELECT r.id,r.kode,r.nama,r.ringkas,r.izin,r.terkunci,
                            (SELECT count(*)::int FROM user_roles ur JOIN users u ON u.id=ur.user_id WHERE ur.role_id=r.id AND u.aktif) AS anggota FROM roles r`;
export const rolesRepo = (db: Db): RolesRepo => ({
  list: () => db.all(`${ROLE_SELECT} ORDER BY r.terkunci DESC, lower(r.nama)`),
  byId: (id) => db.one(`${ROLE_SELECT} WHERE r.id=$1`, [id]),
  byIds: (ids) => db.all(`${ROLE_SELECT} WHERE r.id = ANY($1::int[])`, [ids]),
  idByKode: async (kode) => (await db.one<{ id: number }>('SELECT id FROM roles WHERE kode=$1', [kode]))?.id ?? null,
  kodeExists: async (kode) => Boolean(await db.one('SELECT 1 FROM roles WHERE kode=$1', [kode])),
  namaExists: async (nama, exceptId) => Boolean(await db.one('SELECT 1 FROM roles WHERE lower(nama)=lower($1) AND ($2::int IS NULL OR id <> $2)', [nama, exceptId ?? null])),
  insert: async (r) => (await db.one<{ id: number }>('INSERT INTO roles(kode,nama,ringkas,izin) VALUES($1,$2,$3,$4) RETURNING id', [r.kode, r.nama, r.ringkas, r.izin]))!.id,
  update: async (id, r) => { await db.q('UPDATE roles SET nama=$1, ringkas=$2, izin=$3 WHERE id=$4', [r.nama, r.ringkas, r.izin, id]); },
  remove: async (id) => { await db.q('DELETE FROM roles WHERE id=$1', [id]); },
  usage: async (id) => (await db.one<{ n: number }>('SELECT count(*)::int AS n FROM user_roles WHERE role_id=$1', [id]))!.n,
  members: (id) => db.all(`SELECT u.id,u.username,u.nama,u.jabatan,un.nama AS unit_nama FROM user_roles ur JOIN users u ON u.id=ur.user_id LEFT JOIN units un ON un.id=u.unit_id
                           WHERE ur.role_id=$1 AND u.aktif ORDER BY lower(u.nama)`, [id]),
  grant: async (roleId, userId) => { await db.q('INSERT INTO user_roles(user_id, role_id) VALUES($1,$2) ON CONFLICT DO NOTHING', [userId, roleId]); },
  revoke: async (roleId, userId) => { await db.q('DELETE FROM user_roles WHERE user_id=$1 AND role_id=$2', [userId, roleId]); },
});

function userWhere(f: { roles: string[]; unit: number | null; aktif: boolean | null; q?: string }) {
  const w = new Where({ sql: 'TRUE', params: [] });
  if (f.roles.length) w.add('EXISTS (SELECT 1 FROM user_roles ur JOIN roles r ON r.id=ur.role_id WHERE ur.user_id=u.id AND r.kode = ANY(?))', f.roles);
  if (f.unit) w.add('u.unit_id = ?', f.unit);
  if (f.aktif === true) w.raw('u.aktif');
  if (f.aktif === false) w.raw('NOT u.aktif');
  if (f.q) w.add('(u.nama ILIKE ? OR u.username ILIKE ? OR u.jabatan ILIKE ?)', `%${f.q}%`);
  return w;
}

export const sessionsRepo = (db: Db): SessionsRepo => ({
  create: async (hash, userId, hours) => {
    await db.q(`INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2, now() + ($3 || ' hours')::interval)`, [hash, userId, String(hours)]);
  },
  async findActor(hash) {
    const row = await db.one<WithRoles<Record<string, unknown>>>(
      `SELECT ${ACTOR_COLS},${ROLE_ROWS} FROM sessions s JOIN users u ON u.id=s.user_id LEFT JOIN units un ON un.id=u.unit_id
        WHERE s.token_hash=$1 AND s.expires_at > now() AND u.aktif`, [hash],
    );
    return row ? (withPerms(row as never) as unknown as Actor) : null;
  },
  delete: async (hash) => { await db.q('DELETE FROM sessions WHERE token_hash=$1', [hash]); },
  deleteOthers: async (userId, keep) => { await db.q('DELETE FROM sessions WHERE user_id=$1 AND token_hash <> $2', [userId, keep]); },
  deleteForUser: async (userId) => { await db.q('DELETE FROM sessions WHERE user_id=$1', [userId]); },
  deleteExpired: async () => { await db.q('DELETE FROM sessions WHERE expires_at < now()'); },
});

/** Unit milik kantor sendiri: dipakai untuk pengguna dan disposisi. Unit instansi lain hanya untuk alamat surat. */
const INTERNAL = '(un.instansi_id IS NULL OR EXISTS (SELECT 1 FROM instansi i WHERE i.id=un.instansi_id AND i.milik_sendiri))';

export const unitsRepo = (db: Db): UnitsRepo => ({
  list: (instansiId) => db.all(
    `SELECT un.*, i.nama AS instansi_nama, ${INTERNAL} AS internal,
            (SELECT count(*)::int FROM users u WHERE u.unit_id=un.id AND u.aktif) AS jumlah_pengguna,
            (SELECT count(*)::int FROM users u WHERE u.unit_id=un.id AND NOT u.aktif) AS jumlah_nonaktif
       FROM units un LEFT JOIN instansi i ON i.id=un.instansi_id
      WHERE ($1::int IS NULL OR un.instansi_id=$1) ORDER BY ${INTERNAL} DESC, lower(i.nama), lower(un.nama)`, [instansiId ?? null]),
  isActive: async (id) => Boolean(await db.one(`SELECT 1 FROM units un WHERE un.id=$1 AND un.aktif AND ${INTERNAL}`, [id])),
  isInternal: async (id) => Boolean(await db.one(`SELECT 1 FROM units un WHERE un.id=$1 AND ${INTERNAL}`, [id])),
  name: async (id) => (await db.one<{ nama: string }>('SELECT nama FROM units WHERE id=$1', [id]))?.nama ?? '',
  codeExists: async (kode) => Boolean(await db.one('SELECT 1 FROM units WHERE upper(kode)=upper($1)', [kode])),
  insert: async (nama, kode, instansiId) => (await db.one<{ id: number }>('INSERT INTO units(nama,kode,instansi_id) VALUES($1,$2,$3) RETURNING id', [nama, kode, instansiId]))!.id,
  update: async (id, nama, aktif, instansiId) => Boolean(await db.one('UPDATE units SET nama=$1, aktif=$2, instansi_id=$3 WHERE id=$4 RETURNING id', [nama, aktif, instansiId, id])),
  ensure: async (kode, nama) => { await db.q('INSERT INTO units(kode,nama) VALUES($1,$2) ON CONFLICT (kode) DO NOTHING', [kode, nama]); },
  idByCode: async (kode) => (await db.one<{ id: number }>('SELECT id FROM units WHERE upper(kode)=upper($1)', [kode]))?.id ?? null,
  idByName: async (instansiId, nama) => (await db.one<{ id: number }>('SELECT id FROM units WHERE instansi_id=$1 AND lower(nama)=lower($2)', [instansiId, nama.trim()]))?.id ?? null,
  remove: (id) => tryDelete(db, 'DELETE FROM units WHERE id=$1', [id]),
  usage: async (id) => (await db.one<{ pengguna: number; nonaktif: number; surat: number }>(
    `SELECT (SELECT count(*)::int FROM users WHERE unit_id=$1 AND aktif) AS pengguna,
            (SELECT count(*)::int FROM users WHERE unit_id=$1 AND NOT aktif) AS nonaktif,
            (SELECT count(*)::int FROM letters_in li, units un WHERE un.id=$1 AND lower(li.unit_kerja)=lower(un.nama))
              + (SELECT count(*)::int FROM letters_out lo, units un WHERE un.id=$1 AND lower(lo.unit_kerja)=lower(un.nama)) AS surat`, [id]))!,
  detachInactiveUsers: async (id) => { await db.q('UPDATE users SET unit_id=NULL WHERE unit_id=$1 AND NOT aktif', [id]); },
  adoptOrphans: async (instansiId) => { await db.q('UPDATE units SET instansi_id=$1 WHERE instansi_id IS NULL', [instansiId]); },
});

export const settingsRepo = (db: Db): SettingsRepo => ({
  get: async <T,>(key: string) => ((await db.one<{ value: T }>('SELECT value FROM settings WHERE key=$1', [key]))?.value ?? null),
  set: async (key, value) => { await db.q('INSERT INTO settings(key,value) VALUES($1,$2) ON CONFLICT (key) DO UPDATE SET value=$2', [key, value]); },
  ensure: async (key, value) => { await db.q('INSERT INTO settings(key,value) VALUES($1,$2) ON CONFLICT (key) DO NOTHING', [key, value]); },
  all: async () => Object.fromEntries((await db.all<{ key: string; value: unknown }>('SELECT key,value FROM settings')).map((x) => [x.key, x.value])),
});

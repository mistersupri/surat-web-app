import type { InstansiFilter, InstansiRepo, KlasifikasiFilter, KlasifikasiRepo, RefsRepo } from '@/server/application/ports';
import type { Instansi, InstansiOption, Klasifikasi, RefItem } from '@/domain/reference';
import type { Db } from '../db/client';
import { like, pageParams, Where } from '../db/visibility';

export const refsRepo = (db: Db): RefsRepo => ({
  list: (kategori, onlyActive) => db.all<RefItem>(
    `SELECT id,kategori,nilai,keterangan,urutan,aktif FROM ref_items WHERE kategori=$1 ${onlyActive ? 'AND aktif' : ''} ORDER BY urutan, lower(nilai)`, [kategori]),
  count: async (kategori) => (await db.one<{ n: number }>('SELECT count(*)::int AS n FROM ref_items WHERE kategori=$1', [kategori]))!.n,
  find: (id) => db.one<RefItem>('SELECT id,kategori,nilai,keterangan,urutan,aktif FROM ref_items WHERE id=$1', [id]),
  exists: async (kategori, nilai, exceptId) => Boolean(await db.one('SELECT 1 FROM ref_items WHERE kategori=$1 AND lower(nilai)=lower($2) AND id<>$3', [kategori, nilai, exceptId ?? 0])),
  canonical: async (kategori, nilai) => (await db.one<{ nilai: string }>('SELECT nilai FROM ref_items WHERE kategori=$1 AND lower(nilai)=lower($2) AND aktif', [kategori, nilai.trim()]))?.nilai ?? null,
  insert: async (v) => (await db.one<{ id: number }>('INSERT INTO ref_items(kategori,nilai,keterangan,urutan) VALUES($1,$2,$3,$4) RETURNING id', [v.kategori, v.nilai, v.keterangan, v.urutan]))!.id,
  update: async (id, v) => Boolean(await db.one('UPDATE ref_items SET nilai=$1, keterangan=$2, urutan=$3, aktif=$4 WHERE id=$5 RETURNING id', [v.nilai, v.keterangan, v.urutan, v.aktif, id])),
  setActive: async (id, aktif) => Boolean(await db.one('UPDATE ref_items SET aktif=$1 WHERE id=$2 RETURNING id', [aktif, id])),
  async usage(kategori, nilai) {
    const sql: Record<string, string> = {
      jenis_surat: `SELECT (SELECT count(*) FROM letters_in WHERE lower(jenis)=lower($1)) + (SELECT count(*) FROM letters_out WHERE lower(jenis)=lower($1)) AS n`,
      sifat: `SELECT (SELECT count(*) FROM letters_in WHERE lower(sifat)=lower($1)) + (SELECT count(*) FROM letters_out WHERE lower(sifat)=lower($1)) AS n`,
      tindakan: `SELECT count(*) AS n FROM dispositions d WHERE EXISTS (SELECT 1 FROM unnest(d.tindakan) t WHERE lower(t)=lower($1))`,
      metode_konfirmasi: `SELECT count(*) AS n FROM confirmations WHERE lower(metode)=lower($1)`,
      metode_kirim: `SELECT count(*) AS n FROM letters_out WHERE lower(sent_method)=lower($1)`,
    };
    return Number((await db.one<{ n: number }>(sql[kategori], [nilai]))?.n ?? 0);
  },
  remove: async (id) => Boolean((await db.q('DELETE FROM ref_items WHERE id=$1', [id])).rowCount),
});

const SORTS = { nama: 'lower(i.nama)', singkatan: 'lower(i.singkatan)', surat: 'jumlah_surat', unit: 'jumlah_unit', dibuat: 'i.id' };
const COLS = `i.id,i.nama,i.singkatan,i.alamat,i.telepon,i.email,i.aktif,i.milik_sendiri,
  (SELECT count(*)::int FROM letters_in li WHERE lower(li.instansi)=lower(i.nama))
    + (SELECT count(*)::int FROM letters_out lo WHERE lower(lo.instansi)=lower(i.nama)) AS jumlah_surat,
  (SELECT count(*)::int FROM units un WHERE un.instansi_id=i.id) AS jumlah_unit`;

function where(f: InstansiFilter) {
  const w = new Where({ sql: 'TRUE', params: [] });
  if (f.aktif != null) w.add('i.aktif = ?', f.aktif);
  if (f.q) w.add('(i.nama ILIKE ? OR i.singkatan ILIKE ? OR i.alamat ILIKE ?)', like(f.q));
  return w;
}

export const instansiRepo = (db: Db): InstansiRepo => ({
  async list(f, q) {
    const w = where(f);
    const pg = pageParams(q, { sorts: SORTS, defaultSort: 'nama', defaultDir: 'asc' });
    const items = await db.all<Instansi>(`SELECT ${COLS} FROM instansi i WHERE ${w.sql} ORDER BY i.milik_sendiri DESC, i.aktif DESC, ${pg.orderBy} LIMIT ${pg.limit} OFFSET ${pg.offset}`, w.params);
    const total = (await db.one<{ n: number }>(`SELECT count(*)::int AS n FROM instansi i WHERE ${w.sql}`, w.params))!.n;
    return { items, total, page: pg.page, pageSize: pg.pageSize };
  },
  all(f) {
    const w = where(f);
    return db.all<Instansi>(`SELECT ${COLS} FROM instansi i WHERE ${w.sql} ORDER BY lower(i.nama) LIMIT 5000`, w.params);
  },
  options: () => db.all<InstansiOption>(
    `SELECT i.id,i.nama,i.singkatan,i.alamat,i.milik_sendiri,
            COALESCE((SELECT array_agg(un.nama ORDER BY lower(un.nama)) FROM units un WHERE un.instansi_id=i.id AND un.aktif), '{}') AS units
       FROM instansi i WHERE i.aktif ORDER BY i.milik_sendiri DESC, lower(i.nama)`),
  find: (id) => db.one<Instansi>(`SELECT ${COLS} FROM instansi i WHERE i.id=$1`, [id]),
  idByName: async (nama) => (await db.one<{ id: number }>('SELECT id FROM instansi WHERE lower(nama)=lower($1)', [nama.trim()]))?.id ?? null,
  insert: async (v) => (await db.one<{ id: number }>('INSERT INTO instansi(nama,singkatan,alamat,telepon,email) VALUES($1,$2,$3,$4,$5) RETURNING id', [v.nama, v.singkatan, v.alamat, v.telepon, v.email]))!.id,
  update: async (id, v) => Boolean(await db.one('UPDATE instansi SET nama=$1,singkatan=$2,alamat=$3,telepon=$4,email=$5,aktif=$6 WHERE id=$7 RETURNING id', [v.nama, v.singkatan, v.alamat, v.telepon, v.email, v.aktif, id])),
  setActive: async (id, aktif) => Boolean(await db.one('UPDATE instansi SET aktif=$1 WHERE id=$2 RETURNING id', [aktif, id])),
  remove: async (id) => Boolean((await db.q('DELETE FROM instansi WHERE id=$1 AND NOT milik_sendiri', [id])).rowCount),
  async ensureOwn(nama, alamat) {
    const own = await db.one<{ id: number }>('SELECT id FROM instansi WHERE milik_sendiri ORDER BY id LIMIT 1');
    if (own) return own.id;
    const same = await db.one<{ id: number }>('SELECT id FROM instansi WHERE lower(nama)=lower($1)', [nama.trim()]);
    if (same) { await db.q('UPDATE instansi SET milik_sendiri=TRUE WHERE id=$1', [same.id]); return same.id; }
    return (await db.one<{ id: number }>('INSERT INTO instansi(nama,alamat,milik_sendiri) VALUES($1,$2,TRUE) RETURNING id', [nama.trim(), alamat]))!.id;
  },
});

/* ---------- Klasifikasi arsip ---------- */

const K_SORTS = { kode: 'k.kode', nama: 'lower(k.nama)', surat: 'jumlah_surat' };
const K_COLS = `k.id,k.kode,k.nama,k.keterangan,k.aktif,
  (SELECT count(*)::int FROM letters_out lo WHERE upper(lo.kode_klasifikasi)=upper(k.kode))
    + (SELECT count(*)::int FROM letters_in li WHERE upper(li.kode_klasifikasi)=upper(k.kode)) AS jumlah_surat`;

function kWhere(f: KlasifikasiFilter) {
  const w = new Where({ sql: 'TRUE', params: [] });
  if (f.aktif != null) w.add('k.aktif = ?', f.aktif);
  if (f.q) w.add('(k.kode ILIKE ? OR k.nama ILIKE ? OR k.keterangan ILIKE ?)', like(f.q));
  return w;
}

export const klasifikasiRepo = (db: Db): KlasifikasiRepo => ({
  async list(f, q) {
    const w = kWhere(f);
    const pg = pageParams(q, { sorts: K_SORTS, defaultSort: 'kode', defaultDir: 'asc' });
    const items = await db.all<Klasifikasi>(`SELECT ${K_COLS} FROM klasifikasi k WHERE ${w.sql} ORDER BY k.aktif DESC, ${pg.orderBy} LIMIT ${pg.limit} OFFSET ${pg.offset}`, w.params);
    const total = (await db.one<{ n: number }>(`SELECT count(*)::int AS n FROM klasifikasi k WHERE ${w.sql}`, w.params))!.n;
    return { items, total, page: pg.page, pageSize: pg.pageSize };
  },
  all(f) {
    const w = kWhere(f);
    return db.all<Klasifikasi>(`SELECT ${K_COLS} FROM klasifikasi k WHERE ${w.sql} ORDER BY k.kode LIMIT 20000`, w.params);
  },
  options: () => db.all('SELECT kode,nama FROM klasifikasi WHERE aktif ORDER BY kode'),
  find: (id) => db.one<Klasifikasi>(`SELECT ${K_COLS} FROM klasifikasi k WHERE k.id=$1`, [id]),
  remove: async (id) => Boolean((await db.q('DELETE FROM klasifikasi WHERE id=$1', [id])).rowCount),
  idByKode: async (kode) => (await db.one<{ id: number }>('SELECT id FROM klasifikasi WHERE upper(kode)=upper($1)', [kode.trim()]))?.id ?? null,
  canonical: async (kode) => (await db.one<{ kode: string }>('SELECT kode FROM klasifikasi WHERE upper(kode)=upper($1) AND aktif', [kode.trim()]))?.kode ?? null,
  insert: async (v) => (await db.one<{ id: number }>('INSERT INTO klasifikasi(kode,nama,keterangan) VALUES($1,$2,$3) RETURNING id', [v.kode, v.nama, v.keterangan]))!.id,
  update: async (id, v) => Boolean(await db.one('UPDATE klasifikasi SET kode=$1,nama=$2,keterangan=$3,aktif=$4 WHERE id=$5 RETURNING id', [v.kode, v.nama, v.keterangan, v.aktif, id])),
  setActive: async (id, aktif) => Boolean(await db.one('UPDATE klasifikasi SET aktif=$1 WHERE id=$2 RETURNING id', [aktif, id])),
});

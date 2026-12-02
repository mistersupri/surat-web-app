import type { Actor } from '@/domain/roles';
import type { BerkasFilter, BerkasIsiRow, BerkasRepo, BerkasRow } from '@/server/application/ports';
import type { Db } from '../db/client';
import { like, pageParams, visibleLettersIn, visibleLettersOut, Where } from '../db/visibility';

const SORTS = { nomor: 'b.nomor', judul: 'lower(b.judul)', tahun: 'b.tahun', isi: 'jumlah_isi', klasifikasi: 'b.kode_klasifikasi' };
const COLS = `b.id,b.nomor,b.judul,b.kode_klasifikasi,b.tahun,b.lokasi,b.keterangan,b.aktif,b.created_at,
  (SELECT count(*)::int FROM berkas_isi bi
     LEFT JOIN letters_in li ON li.id=bi.letter_in_id LEFT JOIN letters_out lo ON lo.id=bi.letter_out_id
    WHERE bi.berkas_id=b.id AND COALESCE(li.deleted_at, lo.deleted_at) IS NULL) AS jumlah_isi`;

function where(f: BerkasFilter) {
  const w = new Where({ sql: 'TRUE', params: [] });
  if (f.aktif != null) w.add('b.aktif = ?', f.aktif);
  if (f.tahun) w.add('b.tahun = ?', f.tahun);
  if (f.klasifikasi) w.add('upper(b.kode_klasifikasi) = upper(?)', f.klasifikasi);
  if (f.q) w.add('(b.nomor ILIKE ? OR b.judul ILIKE ? OR b.lokasi ILIKE ? OR b.kode_klasifikasi ILIKE ? OR b.keterangan ILIKE ?)', like(f.q));
  return w;
}

/** Baris isi berkas dari surat masuk dan keluar yang boleh dilihat pengguna, tanpa surat di tempat sampah. `cond` memakai $1 untuk berkas. */
function isiSql(actor: Actor, cond: string, first: unknown) {
  const vi = visibleLettersIn(actor, 'li', 1);
  const vo = visibleLettersOut(actor, 'lo', 1 + vi.params.length);
  return {
    sql: `SELECT * FROM (
            SELECT bi.id, bi.berkas_id, b.nomor AS berkas_nomor, b.judul AS berkas_judul, 'masuk' AS arah, li.id AS letter_id, bi.urutan, bi.keterangan,
                   li.no_agenda, li.no_surat AS nomor, li.perihal, li.jenis, li.tgl_surat AS tanggal, li.asal AS pihak
              FROM berkas_isi bi JOIN berkas b ON b.id=bi.berkas_id JOIN letters_in li ON li.id=bi.letter_in_id WHERE ${cond} AND ${vi.sql}
            UNION ALL
            SELECT bi.id, bi.berkas_id, b.nomor, b.judul, 'keluar', lo.id, bi.urutan, bi.keterangan,
                   lo.no_agenda, lo.nomor_surat, lo.perihal, lo.jenis, lo.tgl_surat, lo.tujuan
              FROM berkas_isi bi JOIN berkas b ON b.id=bi.berkas_id JOIN letters_out lo ON lo.id=bi.letter_out_id WHERE ${cond} AND ${vo.sql}
          ) x ORDER BY berkas_id, urutan, tanggal, id`,
    params: [first, ...vi.params, ...vo.params],
  };
}

export const berkasRepo = (db: Db): BerkasRepo => ({
  async list(f, q) {
    const w = where(f);
    const pg = pageParams(q, { sorts: SORTS, defaultSort: 'tahun', defaultDir: 'desc' });
    const items = await db.all<BerkasRow>(`SELECT ${COLS} FROM berkas b WHERE ${w.sql} ORDER BY b.aktif DESC, ${pg.orderBy}, b.nomor LIMIT ${pg.limit} OFFSET ${pg.offset}`, w.params);
    const total = (await db.one<{ n: number }>(`SELECT count(*)::int AS n FROM berkas b WHERE ${w.sql}`, w.params))!.n;
    return { items, total, page: pg.page, pageSize: pg.pageSize };
  },
  all(f) {
    const w = where(f);
    return db.all<BerkasRow>(`SELECT ${COLS} FROM berkas b WHERE ${w.sql} ORDER BY b.tahun DESC, b.nomor LIMIT 20000`, w.params);
  },
  find: (id) => db.one<BerkasRow>(`SELECT ${COLS} FROM berkas b WHERE b.id=$1`, [id]),
  idByNomor: async (tahun, nomor) => (await db.one<{ id: number }>('SELECT id FROM berkas WHERE tahun=$1 AND lower(nomor)=lower($2)', [tahun, nomor.trim()]))?.id ?? null,
  insert: async (v, userId) => (await db.one<{ id: number }>(
    'INSERT INTO berkas(nomor,judul,kode_klasifikasi,tahun,lokasi,keterangan,created_by) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id',
    [v.nomor, v.judul, v.kode_klasifikasi, v.tahun, v.lokasi, v.keterangan, userId]))!.id,
  update: async (id, v) => Boolean(await db.one(
    'UPDATE berkas SET nomor=$1,judul=$2,kode_klasifikasi=$3,tahun=$4,lokasi=$5,keterangan=$6,aktif=$7 WHERE id=$8 RETURNING id',
    [v.nomor, v.judul, v.kode_klasifikasi, v.tahun, v.lokasi, v.keterangan, v.aktif, id])),
  setActive: async (id, aktif) => Boolean(await db.one('UPDATE berkas SET aktif=$1 WHERE id=$2 RETURNING id', [aktif, id])),
  remove: async (id) => Boolean((await db.q('DELETE FROM berkas WHERE id=$1', [id])).rowCount),
  async isi(actor, berkasId) {
    const q = isiSql(actor, 'bi.berkas_id=$1', berkasId);
    return db.all<BerkasIsiRow>(q.sql, q.params);
  },
  async allIsi(actor, ids) {
    const q = isiSql(actor, '($1::int[] IS NULL OR bi.berkas_id = ANY($1::int[]))', ids);
    return db.all(q.sql, q.params) as never;
  },
  async addIsi(berkasId, arah, letterId, userId, keterangan) {
    const next = (await db.one<{ n: number }>('SELECT COALESCE(max(urutan),0)+1 AS n FROM berkas_isi WHERE berkas_id=$1', [berkasId]))!.n;
    const col = arah === 'masuk' ? 'letter_in_id' : 'letter_out_id';
    const r = await db.q(`INSERT INTO berkas_isi(berkas_id,${col},urutan,keterangan,created_by) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING`, [berkasId, letterId, next, keterangan, userId]);
    return Boolean(r.rowCount);
  },
  removeIsi: async (berkasId, isiId) => Boolean((await db.q('DELETE FROM berkas_isi WHERE id=$1 AND berkas_id=$2', [isiId, berkasId])).rowCount),
  async searchLetters(actor, q, berkasId, page) {
    const vi = visibleLettersIn(actor, 'li', 1);
    const vo = visibleLettersOut(actor, 'lo', 1 + vi.params.length);
    const k = `$${2 + vi.params.length + vo.params.length}`;
    const params: unknown[] = [berkasId, ...vi.params, ...vo.params];
    // Tanpa kata kunci: semua surat yang terlihat. Dengan kata kunci: cocokkan nomor agenda, nomor surat, perihal, dan pihak.
    if (q) params.push(like(q));
    const fi = q ? `AND (li.no_agenda ILIKE ${k} OR li.no_surat ILIKE ${k} OR li.perihal ILIKE ${k} OR li.asal ILIKE ${k})` : '';
    const fo = q ? `AND (lo.no_agenda ILIKE ${k} OR lo.nomor_surat ILIKE ${k} OR lo.perihal ILIKE ${k} OR lo.tujuan ILIKE ${k})` : '';
    const base = `SELECT 'masuk' AS arah, li.id, li.no_agenda, li.no_surat AS nomor, li.perihal, li.tgl_surat AS tanggal, li.jenis,
                         EXISTS (SELECT 1 FROM berkas_isi bi WHERE bi.berkas_id=$1 AND bi.letter_in_id=li.id) AS sudah
                    FROM letters_in li WHERE ${vi.sql} ${fi}
                  UNION ALL
                  SELECT 'keluar', lo.id, lo.no_agenda, lo.nomor_surat, lo.perihal, lo.tgl_surat, lo.jenis,
                         EXISTS (SELECT 1 FROM berkas_isi bi WHERE bi.berkas_id=$1 AND bi.letter_out_id=lo.id)
                    FROM letters_out lo WHERE ${vo.sql} ${fo}`;
    // $1 = berkas; visibleLetters* mulai dari offset 1, jadi parameternya menempati $2 dan seterusnya.
    const items = await db.all(`SELECT * FROM (${base}) x ORDER BY sudah, tanggal DESC, id DESC LIMIT ${page.limit} OFFSET ${page.offset}`, params);
    const total = (await db.one<{ n: number }>(`SELECT count(*)::int AS n FROM (${base}) x`, params))!.n;
    return { items: items as never, total };
  },
  async letterByRef(actor, ref, arah) {
    const vi = visibleLettersIn(actor, 'li', 0);
    const vo = visibleLettersOut(actor, 'lo', vi.params.length);
    const k = `$${vi.params.length + vo.params.length + 1}`;
    // Kedua cabang selalu ikut agar semua parameter terpakai; arah disaring sesudahnya.
    const rows = await db.all<{ arah: 'masuk' | 'keluar'; id: number }>(
      `SELECT 'masuk' AS arah, li.id FROM letters_in li WHERE ${vi.sql} AND (li.no_agenda=${k} OR lower(li.no_surat)=lower(${k}))
       UNION ALL
       SELECT 'keluar' AS arah, lo.id FROM letters_out lo WHERE ${vo.sql} AND (lo.no_agenda=${k} OR lower(lo.nomor_surat)=lower(${k}))`,
      [...vi.params, ...vo.params, ref.trim()],
    );
    return rows.filter((r) => !arah || r.arah === arah);
  },
});

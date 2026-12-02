import type { Arah, TrashRepo, TrashRow } from '@/server/application/ports';
import type { Db } from '../db/client';

const table = (arah: Arah) => (arah === 'masuk' ? 'letters_in' : 'letters_out');
const fk = (arah: Arah) => (arah === 'masuk' ? 'letter_in_id' : 'letter_out_id');

export const trashRepo = (db: Db): TrashRepo => ({
  list: () => db.all<TrashRow>(
    `SELECT * FROM (
       SELECT 'masuk' AS arah, li.id, li.no_agenda, li.no_surat AS nomor, li.perihal, li.asal AS pihak, li.status, li.deleted_at, u.nama AS deleted_by_nama, li.delete_reason,
              (SELECT count(*)::int FROM attachments a WHERE a.letter_in_id=li.id) AS dokumen
         FROM letters_in li LEFT JOIN users u ON u.id=li.deleted_by WHERE li.deleted_at IS NOT NULL
       UNION ALL
       SELECT 'keluar', lo.id, lo.no_agenda, lo.nomor_surat, lo.perihal, lo.tujuan, lo.status, lo.deleted_at, u.nama, lo.delete_reason,
              (SELECT count(*)::int FROM attachments a WHERE a.letter_out_id=lo.id)
         FROM letters_out lo LEFT JOIN users u ON u.id=lo.deleted_by WHERE lo.deleted_at IS NOT NULL
     ) x ORDER BY deleted_at DESC LIMIT 500`),
  find: (arah, id) => db.one(`SELECT id, no_agenda, (deleted_at IS NOT NULL) AS deleted FROM ${table(arah)} WHERE id=$1`, [id]),
  softDelete: async (arah, id, userId, alasan) => {
    await db.q(`UPDATE ${table(arah)} SET deleted_at=now(), deleted_by=$2, delete_reason=$3, updated_at=now() WHERE id=$1`, [id, userId, alasan]);
  },
  restore: async (arah, id) => {
    await db.q(`UPDATE ${table(arah)} SET deleted_at=NULL, deleted_by=NULL, delete_reason=NULL, updated_at=now() WHERE id=$1`, [id]);
  },
  paths: async (arah, id) => (await db.all<{ path: string }>(`SELECT path FROM attachments WHERE ${fk(arah)}=$1`, [id])).map((x) => x.path),
  purge: async (arah, id) => { await db.q(`DELETE FROM ${table(arah)} WHERE id=$1 AND deleted_at IS NOT NULL`, [id]); },
});

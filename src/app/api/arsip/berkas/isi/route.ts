import { route } from '@/server/http/handler';
import * as archive from '@/server/application/archive';
import { exportTable } from '@/server/http/responses';

/** Daftar isi semua berkas (menurut filter berkas) sebagai unduhan. */
export const GET = route(async ({ deps, ctx, query }) => {
  const t = await archive.exportIsi(deps, ctx, null, query);
  return exportTable(query.format || 'xlsx', 'daftar-isi-berkas', 'Daftar Isi Berkas', t.columns, t.rows);
});

export const dynamic = 'force-dynamic';

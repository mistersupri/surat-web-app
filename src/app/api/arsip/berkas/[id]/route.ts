import { idParam, route } from '@/server/http/handler';
import * as archive from '@/server/application/archive';
import { exportTable, isExport } from '@/server/http/responses';

/** Detail berkas beserta isinya; dengan ?format= menjadi unduhan daftar isi berkas. */
export const GET = route<{ id: string }>(async ({ deps, ctx, params, query }) => {
  const id = idParam(params.id);
  if (isExport(query.format)) {
    const t = await archive.exportIsi(deps, ctx, id, query);
    return exportTable(query.format, `isi-berkas-${id}`, 'Daftar Isi Berkas', t.columns, t.rows);
  }
  return archive.berkasDetail(deps, ctx, id);
});
export const PUT = route<{ id: string }>(async ({ deps, ctx, params, body }) => archive.updateBerkas(deps, ctx, idParam(params.id), (await body()).fields));
export const DELETE = route<{ id: string }>(async ({ deps, ctx, params }) => archive.removeBerkas(deps, ctx, idParam(params.id)));

export const dynamic = 'force-dynamic';

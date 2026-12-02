import { created, route } from '@/server/http/handler';
import * as archive from '@/server/application/archive';
import { exportTable, isExport } from '@/server/http/responses';

export const GET = route(async ({ deps, ctx, query }) => {
  if (isExport(query.format)) {
    const t = await archive.exportBerkas(deps, ctx, query);
    return exportTable(query.format, 'daftar-berkas', 'Daftar Berkas Arsip', t.columns, t.rows);
  }
  return archive.listBerkas(deps, ctx, query);
});
export const POST = route(async ({ deps, ctx, body }) => created(await archive.createBerkas(deps, ctx, (await body()).fields)));

export const dynamic = 'force-dynamic';

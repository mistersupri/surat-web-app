import { created, route } from '@/server/http/handler';
import * as ref from '@/server/application/reference';
import { exportTable, isExport } from '@/server/http/responses';

export const GET = route(async ({ deps, ctx, query }) => {
  if (isExport(query.format)) {
    const t = await ref.exportKlasifikasi(deps, ctx, query);
    return exportTable(query.format, 'klasifikasi-arsip', 'Klasifikasi Arsip', t.columns, t.rows);
  }
  return ref.listKlasifikasi(deps, ctx, query);
});
export const POST = route(async ({ deps, ctx, body }) => created(await ref.createKlasifikasi(deps, ctx, (await body()).fields)));

export const dynamic = 'force-dynamic';

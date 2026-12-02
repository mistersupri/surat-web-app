import { route } from '@/server/http/handler';
import * as insight from '@/server/application/insight';
import * as archive from '@/server/application/archive';
import { exportTable, isExport } from '@/server/http/responses';

export const GET = route(async ({ deps, ctx, query }) => {
  if (isExport(query.format)) {
    const t = await archive.exportLetters(deps, ctx, query);
    return exportTable(query.format, 'arsip-surat', 'Arsip Surat', t.columns, t.rows);
  }
  return insight.archiveSearch(deps, ctx, query);
});

export const dynamic = 'force-dynamic';

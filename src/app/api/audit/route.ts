import { route } from '@/server/http/handler';
import * as admin from '@/server/application/admin';
import { exportTable, isExport } from '@/server/http/responses';

export const GET = route(async ({ deps, ctx, query }) => {
  if (isExport(query.format)) {
    const t = await admin.exportAudit(deps, ctx, query);
    return exportTable(query.format, 'catatan-kegiatan', 'Catatan Kegiatan', t.columns, t.rows);
  }
  return admin.auditLog(deps, ctx, query);
});

export const dynamic = 'force-dynamic';

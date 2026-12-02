import { idParam, route } from '@/server/http/handler';
import * as trash from '@/server/application/trash';

/** Hapus permanen (admin). Surat harus sudah ada di tempat sampah. */
export const DELETE = route<{ arah: string; id: string }>(async ({ deps, ctx, params }) => trash.purge(deps, ctx, params.arah, idParam(params.id)));

export const dynamic = 'force-dynamic';

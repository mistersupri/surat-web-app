import { route } from '@/server/http/handler';
import * as roles from '@/server/application/roles';

/** Tambah atau cabut satu peran untuk banyak pengguna: { role_id, ids, aksi: 'tambah' | 'cabut' }. */
export const POST = route(async ({ deps, ctx, body }) => roles.assign(deps, ctx, (await body()).fields));

export const dynamic = 'force-dynamic';

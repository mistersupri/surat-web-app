import { route } from '@/server/http/handler';
import * as roles from '@/server/application/roles';

/** Tetapkan satu peran untuk banyak pengguna: { role, ids }. */
export const POST = route(async ({ deps, ctx, body }) => roles.assign(deps, ctx, (await body()).fields));

export const dynamic = 'force-dynamic';

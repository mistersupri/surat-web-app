import { created, route } from '@/server/http/handler';
import * as roles from '@/server/application/roles';

export const GET = route(async ({ deps, ctx }) => roles.list(deps, ctx));

/** Buat peran baru: { nama, ringkas, izin: [...] }. */
export const POST = route(async ({ deps, ctx, body }) => created(await roles.create(deps, ctx, (await body()).fields)));

export const dynamic = 'force-dynamic';

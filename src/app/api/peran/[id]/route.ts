import { idParam, route } from '@/server/http/handler';
import * as roles from '@/server/application/roles';

/** Ubah nama, keterangan, dan izin sebuah peran. */
export const PUT = route<{ id: string }>(async ({ deps, ctx, params, body }) => roles.update(deps, ctx, idParam(params.id), (await body()).fields));

export const DELETE = route<{ id: string }>(async ({ deps, ctx, params }) => roles.remove(deps, ctx, idParam(params.id)));

export const dynamic = 'force-dynamic';

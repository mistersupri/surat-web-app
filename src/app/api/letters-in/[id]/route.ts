import * as trash from '@/server/application/trash';
import { idParam, route } from '@/server/http/handler';
import * as lettersIn from '@/server/application/letters-in';

export const GET = route<{ id: string }>(async ({ deps, ctx, params }) => lettersIn.detail(deps, ctx, idParam(params.id)));

export const PUT = route<{ id: string }>(async ({ deps, ctx, params, body }) => { const b = await body(); return lettersIn.update(deps, ctx, idParam(params.id), b.fields, b.files('berkas')); });

export const DELETE = route<{ id: string }>(async ({ deps, ctx, params, body }) => trash.remove(deps, ctx, 'masuk', idParam(params.id), (await body()).fields));

export const dynamic = 'force-dynamic';

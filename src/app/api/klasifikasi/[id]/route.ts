import { idParam, route } from '@/server/http/handler';
import * as ref from '@/server/application/reference';

export const PUT = route<{ id: string }>(async ({ deps, ctx, params, body }) => ref.updateKlasifikasi(deps, ctx, idParam(params.id), (await body()).fields));

export const DELETE = route<{ id: string }>(async ({ deps, ctx, params }) => ref.removeKlasifikasi(deps, ctx, idParam(params.id)));

export const dynamic = 'force-dynamic';

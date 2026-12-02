import { idParam, route } from '@/server/http/handler';
import * as archive from '@/server/application/archive';

export const DELETE = route<{ id: string; isiId: string }>(async ({ deps, ctx, params }) => archive.removeIsi(deps, ctx, idParam(params.id), idParam(params.isiId)));

export const dynamic = 'force-dynamic';

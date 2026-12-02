import { idParam, route } from '@/server/http/handler';
import * as trash from '@/server/application/trash';

export const POST = route<{ arah: string; id: string }>(async ({ deps, ctx, params }) => trash.restore(deps, ctx, params.arah, idParam(params.id)));

export const dynamic = 'force-dynamic';

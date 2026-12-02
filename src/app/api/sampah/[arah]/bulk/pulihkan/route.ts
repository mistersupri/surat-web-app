import { route } from '@/server/http/handler';
import * as trash from '@/server/application/trash';

export const POST = route<{ arah: string }>(async ({ deps, ctx, params, body }) => trash.restoreMany(deps, ctx, params.arah, (await body()).fields));

export const dynamic = 'force-dynamic';

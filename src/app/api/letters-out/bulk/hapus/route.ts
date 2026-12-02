import { route } from '@/server/http/handler';
import * as trash from '@/server/application/trash';

export const POST = route(async ({ deps, ctx, body }) => trash.removeMany(deps, ctx, 'keluar', (await body()).fields));

export const dynamic = 'force-dynamic';

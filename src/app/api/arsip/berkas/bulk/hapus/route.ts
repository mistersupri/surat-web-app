import { route } from '@/server/http/handler';
import * as archive from '@/server/application/archive';

export const POST = route(async ({ deps, ctx, body }) => archive.removeBerkasMany(deps, ctx, (await body()).fields));

export const dynamic = 'force-dynamic';

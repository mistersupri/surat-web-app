import { route } from '@/server/http/handler';
import * as archive from '@/server/application/archive';

export const POST = route(async ({ deps, ctx, body }) => archive.setBerkasActive(deps, ctx, (await body()).fields));

export const dynamic = 'force-dynamic';

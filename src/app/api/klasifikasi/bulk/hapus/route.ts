import { route } from '@/server/http/handler';
import * as reference from '@/server/application/reference';

export const POST = route(async ({ deps, ctx, body }) => reference.removeKlasifikasiMany(deps, ctx, (await body()).fields));

export const dynamic = 'force-dynamic';

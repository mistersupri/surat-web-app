import { route } from '@/server/http/handler';
import * as ref from '@/server/application/reference';

export const POST = route(async ({ deps, ctx, body }) => ref.setKlasifikasiActive(deps, ctx, (await body()).fields));

export const dynamic = 'force-dynamic';

import { route } from '@/server/http/handler';
import * as trash from '@/server/application/trash';

export const GET = route(async ({ deps, ctx }) => trash.list(deps, ctx));

export const dynamic = 'force-dynamic';

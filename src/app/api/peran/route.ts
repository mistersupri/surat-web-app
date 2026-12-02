import { route } from '@/server/http/handler';
import * as roles from '@/server/application/roles';

export const GET = route(async ({ deps, ctx }) => roles.list(deps, ctx));

export const dynamic = 'force-dynamic';

import { idParam, route } from '@/server/http/handler';
import * as lettersIn from '@/server/application/letters-in';

export const POST = route<{ id: string }>(async ({ deps, ctx, params, body }) => lettersIn.review(deps, ctx, idParam(params.id), (await body()).fields));

export const dynamic = 'force-dynamic';

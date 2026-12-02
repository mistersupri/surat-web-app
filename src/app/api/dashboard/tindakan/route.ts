import { route } from '@/server/http/handler';
import * as insight from '@/server/application/insight';

/** Surat yang menunggu tindakan dan dapat dikerjakan pengguna ini, beserta tindakannya. */
export const GET = route(async ({ deps, ctx }) => insight.actionQueue(deps, ctx));

export const dynamic = 'force-dynamic';

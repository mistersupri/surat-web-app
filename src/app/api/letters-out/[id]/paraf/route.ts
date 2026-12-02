import { idParam, route } from '@/server/http/handler';
import * as lettersOut from '@/server/application/letters-out';

/** Pejabat memaraf (setuju, dengan pindaian surat berparaf di `files`) atau meminta revisi. */
export const POST = route<{ id: string }>(async ({ deps, ctx, params, body }) => { const b = await body(); return lettersOut.initial(deps, ctx, idParam(params.id), b.fields, b.files('files')); });

export const dynamic = 'force-dynamic';

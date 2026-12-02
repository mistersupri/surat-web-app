import { idParam, route } from '@/server/http/handler';
import * as lettersOut from '@/server/application/letters-out';

/** Sekretaris pimpinan atau TU menyelesaikan surat: pindaian surat bertanda tangan di `files`. */
export const POST = route<{ id: string }>(async ({ deps, ctx, params, body }) => { const b = await body(); return lettersOut.complete(deps, ctx, idParam(params.id), b.fields, b.files('files')); });

export const dynamic = 'force-dynamic';

import { idParam, route } from '@/server/http/handler';
import * as lettersOut from '@/server/application/letters-out';

/** Penaklik memeriksa surat dari seksi: aksi "setuju" atau "revisi" (catatan wajib). */
export const POST = route<{ id: string }>(async ({ deps, ctx, params, body }) => lettersOut.inspect(deps, ctx, idParam(params.id), (await body()).fields));

export const dynamic = 'force-dynamic';

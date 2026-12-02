import { idParam, route } from '@/server/http/handler';
import * as archive from '@/server/application/archive';

/** Cari surat yang dapat ditambahkan ke berkas (?q=). */
export const GET = route<{ id: string }>(async ({ deps, ctx, params, query }) => archive.searchLetters(deps, ctx, idParam(params.id), query));
/** Tambahkan surat: { items: [{ arah, id }], keterangan? }. */
export const POST = route<{ id: string }>(async ({ deps, ctx, params, body }) => archive.addIsi(deps, ctx, idParam(params.id), (await body()).fields));

export const dynamic = 'force-dynamic';

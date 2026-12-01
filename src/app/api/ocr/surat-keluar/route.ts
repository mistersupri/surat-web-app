import { route } from '@/server/http/handler';
import * as files from '@/server/application/files';

/** Baca pindaian surat keluar yang sudah ditandatangani untuk mengisi formulir pencatatan. */
export const POST = route(async ({ deps, ctx, body }) => files.readLetterPhoto(deps, ctx, (await body()).file('foto'), 'keluar'));
export const maxDuration = 120;

export const dynamic = 'force-dynamic';

import { route } from '@/server/http/handler';
import * as archive from '@/server/application/archive';
import { importTemplate, readImport } from '@/server/http/import';

export const GET = route(async () => importTemplate('isi-berkas', archive.IMPORT_TEMPLATES.isi));
export const POST = route(async ({ deps, ctx, body }) => archive.importIsi(deps, ctx, await readImport(await body())));

export const dynamic = 'force-dynamic';

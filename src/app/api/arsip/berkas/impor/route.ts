import { route } from '@/server/http/handler';
import * as archive from '@/server/application/archive';
import { importTemplate, readImport } from '@/server/http/import';

export const GET = route(async () => importTemplate('berkas', archive.IMPORT_TEMPLATES.berkas));
export const POST = route(async ({ deps, ctx, body }) => archive.importBerkas(deps, ctx, await readImport(await body())));

export const dynamic = 'force-dynamic';

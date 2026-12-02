import { route } from '@/server/http/handler';
import * as admin from '@/server/application/admin';
import { ICON_SIZES, squareIcon } from '@/server/infrastructure/branding/icon';

/** Ikon aplikasi (favicon). Publik karena tampil juga di halaman masuk dan halaman lacak. */
export const GET = route(async ({ deps, query }) => {
  const i = await admin.brandIcon(deps);
  // `s`: ukuran persegi (32, 64, 180, 512) untuk favicon dan ikon layar utama; tanpa `s` berkas asli.
  const size = Number(query.s);
  if ((ICON_SIZES as readonly number[]).includes(size)) {
    const body = await squareIcon(i.body, size).catch(() => null);
    if (body) return new Response(new Uint8Array(body), { headers: { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=86400', 'X-Content-Type-Options': 'nosniff' } });
  }
  return new Response(new Uint8Array(i.body), { headers: { 'Content-Type': i.mime, 'Cache-Control': 'public, max-age=86400', 'X-Content-Type-Options': 'nosniff' } });
}, { auth: false });

export const POST = route(async ({ deps, ctx, body }) => admin.saveBrandIcon(deps, ctx, (await body()).file('file')));
export const DELETE = route(async ({ deps, ctx }) => admin.removeBrandIcon(deps, ctx));

export const dynamic = 'force-dynamic';

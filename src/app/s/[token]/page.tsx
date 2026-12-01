import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { resolveSession } from '@/server/application/auth';
import { qrLanding } from '@/server/application/letters-in';
import { deps } from '@/server/container';
import { SESSION_COOKIE } from '@/server/http/handler';
import { TrackingPage } from '@/features/tracking/tracking-page';

export const metadata: Metadata = { title: 'Lacak Surat', robots: { index: false, follow: false }, referrer: 'no-referrer' };

/**
 * Tujuan kode QR di lembar disposisi. Halaman umum: siapa pun yang memindai tidak diminta masuk atau membuat
 * akun. Pegawai yang sudah masuk dan berhak dibawa ke suratnya; pengunjung lain ke halaman lacak.
 */
export default async function Page({ params }: { params: Promise<{ token: string }> }) {
  const d = deps();
  const actor = await resolveSession(d, (await cookies()).get(SESSION_COOKIE)?.value);
  const r = await qrLanding(d, actor, (await params).token);
  if ('to' in r) redirect(r.to);
  return <TrackingPage initial="" notice={r.tercatat
    ? 'Surat ini tercatat di kantor kami. Statusnya dapat dilihat dengan kode lacak pada tanda terima yang diberikan saat surat diserahkan.'
    : 'Kode QR ini tidak dikenal. Periksa kembali, atau masukkan kode lacak dari tanda terima.'} />;
}

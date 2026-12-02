'use client';
import { useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { ActionDialog } from '@/components/app/action-dialog';
import { BulkBar, SelectAll, SelectRow, useSelection } from '@/components/app/bulk';
import { Page, PageHeader, Panel } from '@/components/app/page';
import { Async, Empty } from '@/components/app/states';
import { Stamp } from '@/components/app/status';
import { useAction } from '@/components/app/use-action';
import { useUser } from '@/components/app/user-context';
import { STATUS_IN } from '@/domain/letter-in';
import { STATUS_OUT } from '@/domain/letter-out';
import { api } from '@/lib/api-client';
import { fmtDateTime } from '@/lib/format';
import { can } from '@/domain/roles';

interface TrashRow { arah: 'masuk' | 'keluar'; id: number; no_agenda: string; nomor: string | null; perihal: string; pihak: string; status: string; deleted_at: string; deleted_by_nama: string | null; delete_reason: string | null; dokumen: number }
const KEYS = ['sampah', 'letters-in', 'letters-out', 'arsip', 'dashboard'];
const key = (r: TrashRow) => `${r.arah}:${r.id}`;

/**
 * Tempat sampah surat: surat yang dihapus (soft delete) dapat dipulihkan oleh Tata Usaha atau admin. Hanya admin yang dapat
 * menghapus permanen, yang membuang data, riwayat, dan filenya.
 */
export function TrashPage() {
  const me = useUser();
  const q = useQuery({ queryKey: ['sampah'], queryFn: () => api.get<TrashRow[]>('/sampah') });
  const rows = q.data || [];
  // Pilihan memakai id numerik; surat masuk dan keluar dibedakan lewat indeks baris agar id yang sama tidak bentrok.
  const sel = useSelection(rows.map((_, i) => i), String(rows.length));
  const [confirm, setConfirm] = useState<'pulih' | 'permanen' | null>(null);
  const picked = sel.selected.map((i) => rows[i]).filter(Boolean);
  const run = useAction(async (mode: 'pulih' | 'permanen') => {
    let ok = 0; const gagal: string[] = [];
    for (const arah of ['masuk', 'keluar'] as const) {
      const ids = picked.filter((r) => r.arah === arah).map((r) => r.id);
      if (!ids.length) continue;
      const r = await api.post<{ ok: number; gagal: number; results: { id: number; ok: boolean; error?: string }[] }>(`/sampah/${arah}/bulk/${mode === 'pulih' ? 'pulihkan' : 'hapus-permanen'}`, { ids });
      ok += r.ok;
      gagal.push(...r.results.filter((x) => !x.ok).map((x) => x.error || 'Gagal'));
    }
    if (gagal.length) throw new Error(`${ok} berhasil, ${gagal.length} gagal: ${gagal[0]}`);
    return ok;
  }, { success: (n, mode) => `${n} surat ${mode === 'pulih' ? 'dipulihkan' : 'dihapus permanen'}.`, keys: KEYS, onDone: () => { setConfirm(null); sel.clear(); } });
  return (
    <Page wide>
      <PageHeader title="Tempat Sampah" intro="Surat yang dihapus berada di sini. Surat dapat dipulihkan kapan saja. Hapus permanen membuang surat beserta dokumen dan riwayatnya, dan tidak dapat dibatalkan." />
      <Panel>
        <Async q={q} isEmpty={(d) => d.length === 0} empty={<div className="p-4"><Empty title="Tempat sampah kosong" text="Surat yang dihapus dari Surat Masuk atau Surat Keluar akan tampil di sini." /></div>}>
          {(d) => (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-12 pl-5"><SelectAll sel={sel} /></TableHead>
                  <TableHead>Surat</TableHead>
                  <TableHead className="hidden md:table-cell">Status terakhir</TableHead>
                  <TableHead className="hidden lg:table-cell">Dihapus</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {d.map((r, i) => (
                  <TableRow key={key(r)} data-state={sel.has(i) ? 'selected' : undefined}>
                    <TableCell className="pl-5"><SelectRow sel={sel} id={i} label={r.perihal} /></TableCell>
                    <TableCell className="max-w-lg">
                      <span className="flex flex-wrap items-center gap-2"><Badge tone={r.arah === 'masuk' ? 'accent' : 'yellow'}>{r.arah === 'masuk' ? 'Masuk' : 'Keluar'}</Badge><Stamp>{r.no_agenda}</Stamp></span>
                      <span className="block font-semibold [overflow-wrap:anywhere]">{r.perihal}</span>
                      <span className="block text-muted-foreground [overflow-wrap:anywhere]">{r.nomor || 'Belum bernomor'} · {r.arah === 'masuk' ? 'Dari' : 'Kepada'} {r.pihak} · {r.dokumen} dokumen</span>
                    </TableCell>
                    <TableCell className="hidden md:table-cell">{(r.arah === 'masuk' ? STATUS_IN : STATUS_OUT)[r.status as never] || r.status}</TableCell>
                    <TableCell className="hidden text-muted-foreground lg:table-cell">{fmtDateTime(r.deleted_at)}{r.deleted_by_nama ? ` oleh ${r.deleted_by_nama}` : ''}{r.delete_reason ? <span className="block">Alasan: {r.delete_reason}</span> : null}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </Async>
      </Panel>
      <BulkBar sel={sel}>
        <Button size="sm" onClick={() => setConfirm('pulih')}>Pulihkan</Button>
        {can.admin(me) && <Button size="sm" variant="destructive" onClick={() => setConfirm('permanen')}>Hapus permanen</Button>}
      </BulkBar>
      {confirm && (
        <ActionDialog open onOpenChange={(o) => !o && setConfirm(null)} danger={confirm === 'permanen'} title={confirm === 'pulih' ? `Pulihkan ${sel.count} surat?` : `Hapus permanen ${sel.count} surat?`}
          confirmLabel={confirm === 'pulih' ? 'Pulihkan' : 'Hapus Permanen'} pending={run.isPending} error={run.error?.message}
          description={confirm === 'pulih' ? 'Surat kembali tampil di daftar, arsip, dan pencarian dengan status terakhirnya.' : 'Surat, dokumen, dan seluruh riwayatnya dibuang dan tidak dapat dikembalikan. Pertimbangkan membuat cadangan lebih dulu.'}
          onConfirm={() => run.mutate(confirm)} />
      )}
      <p className="text-sm text-muted-foreground">Surat dibuka dari daftar setelah dipulihkan. <Link href="/surat-masuk">Ke Surat Masuk</Link></p>
    </Page>
  );
}

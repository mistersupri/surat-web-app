'use client';
import { useState } from 'react';
import { Textarea } from '@/components/ui/input';
import { ActionDialog } from '@/components/app/action-dialog';
import { Field } from '@/components/app/form-field';
import { useAction } from '@/components/app/use-action';
import { api } from '@/lib/api-client';

/**
 * Konfirmasi hapus. Server menolak dengan alasan yang jelas bila data masih dipakai (dan menyarankan menonaktifkan),
 * alasan itu tampil di dalam dialog. `withReason`: menanyakan alasan (untuk surat yang dipindah ke tempat sampah).
 */
export function DeleteDialog({ open, onOpenChange, title, description, path, keys, success, confirmLabel = 'Hapus', withReason, onDone }: {
  open: boolean; onOpenChange: (o: boolean) => void; title: string; description: React.ReactNode; path: string; keys: string[];
  success: string; confirmLabel?: string; withReason?: boolean; onDone?: () => void;
}) {
  const [alasan, setAlasan] = useState('');
  const act = useAction(() => api.del(path, withReason ? { alasan } : undefined), { success, keys, onDone: () => { onOpenChange(false); onDone?.(); } });
  return (
    <ActionDialog open={open} onOpenChange={onOpenChange} danger title={title} description={description} confirmLabel={confirmLabel} pending={act.isPending}
      error={act.error?.message} onConfirm={() => act.mutate()}>
      {withReason && <Field label="Alasan" hint="Boleh dikosongkan. Tercatat di riwayat surat.">{(p) => <Textarea {...p} rows={2} value={alasan} onChange={(e) => setAlasan(e.target.value)} />}</Field>}
    </ActionDialog>
  );
}

'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { cn } from '@/lib/utils';

/** Bagian bilah untuk unggahan; sisanya untuk pembacaan. */
const UPLOAD_SHARE = 25;
/** Pembacaan tidak dapat dilaporkan server, jadi persennya perkiraan: mendekati 95% sesuai lamanya lazim (5 sampai 15 detik), lalu 100% saat hasil tiba. */
const READ_TAU_MS = 7000;
const CAP = 95;

export type OcrStage = 'diam' | 'unggah' | 'baca' | 'selesai';

/**
 * Kemajuan pembacaan surat. Unggahan berasal dari pengukuran sebenarnya (byte terkirim); tahap membaca perkiraan berdasarkan waktu.
 * Panggil `start()` sebelum mengirim, berikan `onUpload` ke unggahan, dan `finish()` atau `reset()` di akhir.
 */
export function useOcrProgress() {
  const [percent, setPercent] = useState(0);
  const [stage, setStage] = useState<OcrStage>('diam');
  const readStart = useRef<number | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  const stop = useCallback(() => { if (timer.current) { clearInterval(timer.current); timer.current = null; } }, []);
  useEffect(() => stop, [stop]);

  const startReading = useCallback(() => {
    if (readStart.current != null) return;
    readStart.current = Date.now();
    setStage('baca');
    stop();
    timer.current = setInterval(() => {
      const t = Date.now() - (readStart.current ?? Date.now());
      setPercent(Math.round(UPLOAD_SHARE + (CAP - UPLOAD_SHARE) * (1 - Math.exp(-t / READ_TAU_MS))));
    }, 200);
  }, [stop]);

  const start = useCallback(() => { stop(); readStart.current = null; setPercent(0); setStage('unggah'); }, [stop]);
  const onUpload = useCallback((fraction: number) => {
    if (readStart.current != null) return;
    setPercent(Math.round(Math.min(1, fraction) * UPLOAD_SHARE));
    if (fraction >= 1) startReading();
  }, [startReading]);
  const finish = useCallback(() => { stop(); readStart.current = null; setPercent(100); setStage('selesai'); }, [stop]);
  const reset = useCallback(() => { stop(); readStart.current = null; setPercent(0); setStage('diam'); }, [stop]);
  return { percent, stage, start, onUpload, finish, reset };
}

const STAGE_LABEL: Record<OcrStage, string> = { diam: '', unggah: 'Mengunggah berkas…', baca: 'Membaca isi surat…', selesai: 'Selesai' };

/** Bilah kemajuan dengan persen dan nama tahap. Pembaca layar mendapat nilai lewat role progressbar. */
export function OcrProgress({ percent, stage, fileName, className }: { percent: number; stage: OcrStage; fileName?: string; className?: string }) {
  return (
    <div className={cn('flex flex-col gap-2', className)} aria-live="polite">
      <div className="flex items-baseline justify-between gap-3 text-sm">
        <span className="min-w-0 truncate font-semibold">{STAGE_LABEL[stage]}{fileName ? <span className="font-normal text-muted-foreground"> {fileName}</span> : null}</span>
        <span className="shrink-0 tabular-nums font-semibold" aria-hidden>{percent}%</span>
      </div>
      <div role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} aria-valuetext={`${STAGE_LABEL[stage]} ${percent} persen`} aria-label="Kemajuan pembacaan surat"
        className="h-2.5 w-full overflow-hidden rounded-full bg-muted">
        <div className="h-full rounded-full bg-primary transition-[width] duration-300 ease-out motion-reduce:transition-none" style={{ width: `${percent}%` }} />
      </div>
      <p className="text-sm text-muted-foreground">Persen saat membaca adalah perkiraan; biasanya 5 sampai 15 detik. Jangan tutup halaman ini.</p>
    </div>
  );
}

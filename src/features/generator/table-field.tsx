'use client';
import { useId, useState } from 'react';
import { ClipboardPasteIcon, PlusIcon, Trash2Icon } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input, Textarea } from '@/components/ui/input';
import type { TableColumn } from '@/domain/letter-out';
import { tableRows } from '@/domain/letter-out';

/**
 * Isian tabel berulang (mis. daftar siswa PKL): satu baris formulir per baris tabel. Kolom nomor diisi 1, 2, 3
 * otomatis. Daftar panjang dapat ditempel langsung dari Excel (salin sel, lalu tempel).
 */
export function TableField({ id, columns, value, onChange, invalid, describedBy }: {
  id: string; columns: TableColumn[]; value: string; onChange: (json: string) => void; invalid?: boolean; describedBy?: string;
}) {
  const cols = columns.filter((c) => !c.auto);
  const rows = tableRows(value);
  const list = rows.length ? rows : [{}];
  const [paste, setPaste] = useState<string | null>(null);
  const pasteId = useId();
  const emit = (next: Record<string, string>[]) => onChange(JSON.stringify(next));
  const setCell = (i: number, col: string, v: string) => emit(list.map((r, j) => (j === i ? { ...r, [col]: v } : r)));
  const applyPaste = () => {
    const lines = (paste || '').split(/\r?\n/).map((l) => l.replace(/\s+$/, '')).filter((l) => l.trim());
    if (!lines.length) { setPaste(null); return; }
    const parsed = lines.map((l) => {
      let cells = l.split('\t');
      // Kolom nomor ikut tersalin dari Excel: buang bila jumlah kolomnya lebih satu dan sel pertama berupa angka.
      if (cells.length === cols.length + 1 && /^\d+\.?$/.test(cells[0].trim())) cells = cells.slice(1);
      return Object.fromEntries(cols.map((c, k) => [c.name, (cells[k] || '').trim()]));
    });
    const kept = list.filter((r) => Object.values(r).some((v) => String(v).trim()));
    emit([...kept, ...parsed]);
    toast.success(`${parsed.length} baris ditambahkan.`);
    setPaste(null);
  };
  return (
    <div id={id} aria-describedby={describedBy} className={`flex min-w-0 flex-col gap-2 rounded-xl border p-3 ${invalid ? 'border-late' : 'border-border'}`}>
      <ol className="flex flex-col gap-3">
        {list.map((r, i) => (
          <li key={i} className="flex flex-col gap-2 rounded-lg bg-muted/60 p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-semibold">Baris {i + 1}</span>
              <Button type="button" size="sm" variant="ghost" disabled={list.length === 1 && !Object.values(r).some(Boolean)}
                onClick={() => emit(list.filter((_, j) => j !== i))} aria-label={`Hapus baris ${i + 1}`}><Trash2Icon aria-hidden /> Hapus</Button>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              {cols.map((c) => (
                <label key={c.name} className="flex min-w-0 flex-col gap-1 text-sm">
                  <span className="text-muted-foreground">{c.label}</span>
                  <Input value={r[c.name] || ''} onChange={(e) => setCell(i, c.name, e.target.value)} />
                </label>
              ))}
            </div>
          </li>
        ))}
      </ol>
      <div className="flex flex-col gap-2 sm:flex-row">
        <Button type="button" variant="outline" size="sm" onClick={() => emit([...list, {}])}><PlusIcon aria-hidden /> Tambah baris</Button>
        <Button type="button" variant="outline" size="sm" onClick={() => setPaste(paste === null ? '' : null)} aria-expanded={paste !== null} aria-controls={pasteId}><ClipboardPasteIcon aria-hidden /> Tempel dari Excel</Button>
      </div>
      {paste !== null && (
        <div id={pasteId} className="flex flex-col gap-2">
          <p className="text-sm text-muted-foreground">Salin sel dari Excel dengan urutan kolom: {cols.map((c) => c.label).join(', ')}. Satu baris Excel menjadi satu baris tabel.</p>
          <Textarea rows={5} value={paste} onChange={(e) => setPaste(e.target.value)} aria-label="Tempel baris dari Excel" className="font-mono text-sm" />
          <div className="flex gap-2"><Button type="button" size="sm" onClick={applyPaste}>Tambahkan baris</Button><Button type="button" size="sm" variant="ghost" onClick={() => setPaste(null)}>Batal</Button></div>
        </div>
      )}
    </div>
  );
}

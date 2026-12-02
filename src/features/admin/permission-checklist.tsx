'use client';
import { Checkbox } from '@/components/ui/checkbox';
import type { PermissionInfo } from '@/domain/permissions';
import { cn } from '@/lib/utils';

/** Ceklis izin dikelompokkan menurut bidangnya. Setiap baris dapat diketuk penuh (44px di layar sentuh). */
export function PermissionChecklist({ katalog, kelompok, value, onChange, disabled, className }: {
  katalog: PermissionInfo[]; kelompok: string[]; value: string[]; onChange: (v: string[]) => void; disabled?: boolean; className?: string;
}) {
  const toggle = (kode: string) => onChange(value.includes(kode) ? value.filter((x) => x !== kode) : [...value, kode]);
  return (
    <div className={cn('flex flex-col gap-5', className)}>
      {kelompok.map((g) => {
        const items = katalog.filter((p) => p.kelompok === g);
        const dipilih = items.filter((p) => value.includes(p.kode)).length;
        return (
          <fieldset key={g} className="flex min-w-0 flex-col gap-1.5" disabled={disabled}>
            <legend className="mb-1 flex w-full items-baseline justify-between gap-3 text-sm font-bold">
              <span>{g}</span>
              <span className="font-normal text-muted-foreground">{dipilih} dari {items.length}</span>
            </legend>
            {items.map((p) => (
              <label key={p.kode} className={cn('flex min-h-11 items-start gap-3 rounded-xl border border-border bg-card px-3.5 py-2.5 text-sm transition-colors duration-150 sm:min-h-10',
                disabled ? 'cursor-default opacity-80' : 'cursor-pointer hover:bg-muted', value.includes(p.kode) && 'border-primary bg-primary-soft')}>
                <Checkbox className="mt-0.5" checked={value.includes(p.kode)} disabled={disabled} onCheckedChange={() => toggle(p.kode)} />
                <span className="flex min-w-0 flex-col">
                  <span className="font-semibold">{p.label}</span>
                  {p.deskripsi && <span className="text-muted-foreground">{p.deskripsi}</span>}
                </span>
              </label>
            ))}
          </fieldset>
        );
      })}
    </div>
  );
}

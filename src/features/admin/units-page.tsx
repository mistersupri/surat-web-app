'use client';
import { useMemo, useState } from 'react';
import { PlusIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { Input, NativeSelect } from '@/components/ui/input';
import { DeleteDialog } from '@/components/app/delete-dialog';
import { ActionDialog } from '@/components/app/action-dialog';
import { Field } from '@/components/app/form-field';
import { Page, PageHeader, Section } from '@/components/app/page';
import { ExportMenu, ImportButton } from '@/components/app/data-table';
import { Async, Empty } from '@/components/app/states';
import { Stamp } from '@/components/app/status';
import { useAction } from '@/components/app/use-action';
import { useUser } from '@/components/app/user-context';
import { useUnits, type UnitOption } from '@/features/letters-in/api';
import { useInstansiOptions } from '@/features/reference/api';
import { api } from '@/lib/api-client';
import { can } from '@/domain/roles';

const KEYS = ['units', 'user-options', 'instansi', 'instansi-options'];

/**
 * Unit kerja adalah bagian dari instansi. Unit kantor sendiri dipakai untuk pengguna dan disposisi; unit instansi lain
 * menjadi pilihan alamat pengirim dan tujuan surat.
 */
export function UnitsPage() {
  const user = useUser();
  const units = useUnits();
  const [edit, setEdit] = useState<UnitOption | 'baru' | null>(null);
  const [del, setDel] = useState<UnitOption | null>(null);
  const groups = useMemo(() => {
    const m = new Map<string, { nama: string; internal: boolean; items: UnitOption[] }>();
    for (const u of units.data || []) {
      const k = String(u.instansi_id ?? 0);
      if (!m.has(k)) m.set(k, { nama: u.instansi_nama || 'Tanpa instansi', internal: u.internal, items: [] });
      m.get(k)!.items.push(u);
    }
    return [...m.values()];
  }, [units.data]);
  return (
    <Page>
      <PageHeader title="Unit Kerja" intro="Unit kerja adalah bagian dari instansi. Unit kantor sendiri dipakai untuk akun pengguna dan disposisi; unit instansi lain menjadi pilihan pengirim dan tujuan surat.">
        <ImportButton path="/units/impor" title="Impor unit kerja dari Excel" desc="Kolom: Instansi, Nama, Kode. Instansi kosong berarti kantor sendiri; instansi yang belum ada dibuat." keys={KEYS} />
        <ExportMenu path="/units" params={{}} />
        <Button onClick={() => setEdit('baru')}><PlusIcon aria-hidden /> Tambah Unit</Button>
      </PageHeader>
      <Async q={units} empty={<Empty title="Belum ada unit kerja" />}>
        {() => groups.map((g) => (
          <Section key={g.nama} title={<span className="flex flex-wrap items-center gap-2">{g.nama}{g.internal && <Badge tone="ok">Kantor kami</Badge>}</span>}>
            <ul className="flex flex-col gap-3">
              {g.items.map((u) => (
                <li key={u.id}><Card><CardContent className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex min-w-0 flex-col gap-1">
                    <p className="flex flex-wrap items-center gap-2 text-base font-bold">{u.nama}{!u.aktif && <Badge tone="late">Tidak dipakai</Badge>}</p>
                    <p className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground"><Stamp>{u.kode}</Stamp>{u.internal ? `${u.jumlah_pengguna} pengguna aktif${u.jumlah_nonaktif ? `, ${u.jumlah_nonaktif} nonaktif` : ''}` : 'Untuk alamat surat'}</p>
                  </div>
                  <div className="flex gap-2">
                    <Button variant="outline" onClick={() => setEdit(u)}>Ubah</Button>
                    {can.admin(user) && <Button variant="destructive" onClick={() => setDel(u)} aria-label={`Hapus ${u.nama}`}>Hapus</Button>}
                  </div>
                </CardContent></Card></li>
              ))}
            </ul>
          </Section>
        ))}
      </Async>
      {del && <DeleteDialog open onOpenChange={(o) => !o && setDel(null)} title={`Hapus unit ${del.nama}?`} path={`/units/${del.id}`} keys={KEYS} success="Unit kerja sudah dihapus."
        description="Hanya dapat dihapus bila tidak punya pengguna aktif dan belum dipakai surat atau disposisi. Pengguna yang sudah dinonaktifkan dilepas dari unit ini. Selain itu cukup ditandai tidak dipakai." />}
      {edit && <UnitDialog unit={edit === 'baru' ? null : edit} onClose={() => setEdit(null)} />}
    </Page>
  );
}

function UnitDialog({ unit, onClose }: { unit: UnitOption | null; onClose: () => void }) {
  const instansi = useInstansiOptions().data || [];
  const own = instansi.find((x) => x.milik_sendiri);
  const [nama, setNama] = useState(unit?.nama || '');
  const [kode, setKode] = useState(unit?.kode || '');
  const [instansiId, setInstansiId] = useState(String(unit?.instansi_id ?? ''));
  const [aktif, setAktif] = useState(unit?.aktif ?? true);
  const [err, setErr] = useState<string | null>(null);
  const body = { nama, aktif, instansi_id: instansiId || own?.id || null, ...(unit ? {} : { kode }) };
  const save = useAction(() => (unit ? api.put(`/units/${unit.id}`, body) : api.post('/units', body)), {
    success: unit ? 'Unit kerja sudah disimpan.' : 'Unit kerja baru sudah ditambahkan.', keys: KEYS, onDone: onClose,
  });
  return (
    <ActionDialog open onOpenChange={(o) => !o && onClose()} title={unit ? `Ubah unit ${unit.nama}` : 'Tambah unit kerja'} error={err || save.error?.message}
      confirmLabel={unit ? 'Simpan Perubahan' : 'Tambah Unit'} pending={save.isPending}
      onConfirm={() => { if (!nama.trim()) return setErr('Nama unit wajib diisi.'); setErr(null); save.mutate(); }}>
      <div className="flex flex-col gap-5">
        <Field label="Instansi" required hint="Unit kerja adalah bagian dari instansi ini.">
          {(p) => (
            <NativeSelect {...p} value={instansiId || String(own?.id ?? '')} onChange={(e) => setInstansiId(e.target.value)}>
              {instansi.map((x) => <option key={x.id} value={x.id}>{x.nama}{x.milik_sendiri ? ' (kantor kami)' : ''}</option>)}
            </NativeSelect>
          )}
        </Field>
        <Field label="Nama unit" required hint="Contoh: Subbagian Tata Usaha, Bidang SMP, Seksi Sarana Prasarana.">{(p) => <Input {...p} value={nama} onChange={(e) => setNama(e.target.value)} />}</Field>
        {unit ? <p>Kode unit: <Stamp>{unit.kode}</Stamp> (tidak dapat diubah karena dapat dipakai pada nomor surat)</p>
          : <Field label="Kode unit" hint="Singkatan pendek, misalnya SAR. Kosongkan agar dibuat dari nama.">{(p) => <Input {...p} value={kode} onChange={(e) => setKode(e.target.value.toUpperCase())} />}</Field>}
        {unit && (
          <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-md border border-border px-3 text-sm">
            <Checkbox checked={aktif} onCheckedChange={(c) => setAktif(c === true)} /> Unit masih dipakai
          </label>
        )}
      </div>
    </ActionDialog>
  );
}

'use client';
import { useMemo, useState } from 'react';
import { LockIcon, PlusIcon, UserPlusIcon } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input, NativeSelect, Textarea } from '@/components/ui/input';
import { ActionDialog } from '@/components/app/action-dialog';
import { BulkBar, SelectAll, SelectRow, useBulkAction, useSelection } from '@/components/app/bulk';
import { DeleteDialog } from '@/components/app/delete-dialog';
import { Field } from '@/components/app/form-field';
import { SearchForm } from '@/components/app/list-controls';
import { Page, PageHeader, Panel, Section } from '@/components/app/page';
import { Async, Empty } from '@/components/app/states';
import { useAction } from '@/components/app/use-action';
import { useUser } from '@/components/app/user-context';
import { useUserOptions } from '@/features/letters-in/api';
import { api } from '@/lib/api-client';
import { cn } from '@/lib/utils';
import { PermissionChecklist } from './permission-checklist';
import { useRoles, type RoleItem, type RolesData } from './roles-api';

const KEYS = ['peran', 'users', 'user-options'];

/** Tahap alur surat dan izin yang diperlukan, supaya admin tahu tahap mana yang belum punya pemegang. */
const ALUR: { tahap: string; izin: string }[] = [
  { tahap: 'Mencatat surat masuk, mengajukan, dan merevisi', izin: 'masuk.catat' },
  { tahap: 'Meninjau surat masuk (setuju atau revisi)', izin: 'surat.tinjau' },
  { tahap: 'Mengunggah surat disposisi dan menyerahkannya ke pejabat', izin: 'masuk.disposisi' },
  { tahap: 'Memutuskan disposisi dan menugaskan', izin: 'masuk.putuskan' },
  { tahap: 'Menerima disposisi unit dan meneruskan ke seksi', izin: 'unit.kepala' },
  { tahap: 'Mengerjakan tugas dan mengunggah surat keluar', izin: 'keluar.tulis' },
  { tahap: 'Memeriksa surat keluar dari seksi', izin: 'surat.tinjau' },
  { tahap: 'Memeriksa dan memaraf surat keluar', izin: 'keluar.paraf' },
  { tahap: 'Mengunggah surat keluar yang sudah ditandatangani kepala instansi', izin: 'keluar.ttd' },
];

/**
 * Peran adalah ceklis izin yang diberi nama. Admin dapat mengubah izin peran, membuat peran baru, dan menetapkan
 * peran ke pengguna; satu pengguna boleh memegang beberapa peran dan izinnya digabung. Perubahan berlaku pada tindakan berikutnya.
 */
export function RolesPage() {
  const me = useUser();
  const q = useRoles();
  const [pick, setPick] = useState<number | null>(null);
  const [creating, setCreating] = useState(false);
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState(false);
  const roles = q.data?.peran;
  const current = roles?.find((r) => r.id === pick) ?? roles?.[0];
  const members = current?.anggota_daftar || [];
  const sel = useSelection(members.filter((m) => m.id !== me.id).map((m) => m.id), String(current?.id));
  const bulk = useBulkAction(KEYS, (id) => members.find((m) => m.id === id)?.nama || `Pengguna ${id}`);
  return (
    <Page wide>
      <PageHeader title="Peran" intro="Peran adalah kumpulan izin: centang apa saja yang boleh dilakukan pemegangnya. Satu pengguna boleh punya beberapa peran, izinnya digabung.">
        <Button onClick={() => setCreating(true)}><PlusIcon aria-hidden /> Buat Peran Baru</Button>
      </PageHeader>
      <Async q={q} isEmpty={() => false}>
        {(d) => (
          <div className="grid gap-6 lg:grid-cols-[320px_minmax(0,1fr)]">
            <nav aria-label="Daftar peran" className="flex flex-col gap-2">
              {d.peran.map((r) => (
                <button key={r.id} type="button" aria-pressed={current?.id === r.id} onClick={() => setPick(r.id)}
                  className={cn('flex min-h-14 w-full cursor-pointer flex-col gap-0.5 rounded-2xl border px-4 py-3 text-left transition-colors', current?.id === r.id ? 'border-primary bg-primary-soft' : 'border-border bg-card hover:bg-muted')}>
                  <span className="flex items-center justify-between gap-2 font-semibold">
                    <span className="flex min-w-0 items-center gap-1.5">{r.terkunci && <LockIcon aria-label="Terkunci" className="size-3.5 shrink-0 text-muted-foreground" />}<span className="truncate">{r.nama}</span></span>
                    <Badge tone={r.anggota ? 'neutral' : 'warn'}>{r.anggota} pengguna</Badge>
                  </span>
                  <span className="line-clamp-2 text-sm text-muted-foreground">{r.ringkas || `${r.izin.length} izin`}</span>
                </button>
              ))}
            </nav>

            <div className="flex min-w-0 flex-col gap-6">
              {current && (
                <>
                  <RoleEditor key={current.id} role={current} data={d} onRemove={() => setRemoving(true)} />
                  <Section title={`Anggota (${members.length})`} action={<Button onClick={() => setAdding(true)}><UserPlusIcon aria-hidden /> Tambah Pengguna</Button>}>
                    <Panel>
                      {members.length === 0 ? <div className="p-4"><Empty compact title="Belum ada pengguna dengan peran ini" text="Tambahkan pengguna dengan tombol di atas." /></div> : (
                        <ul className="flex flex-col divide-y divide-line">
                          <li className="flex items-center gap-3 px-5 py-2 text-sm text-muted-foreground"><SelectAll sel={sel} /> Pilih semua</li>
                          {members.map((m) => (
                            <li key={m.id} className="flex items-center gap-3 px-5 py-3" data-state={sel.has(m.id) ? 'selected' : undefined}>
                              {m.id !== me.id ? <SelectRow sel={sel} id={m.id} label={m.nama} /> : <span className="size-4" />}
                              <div className="flex min-w-0 flex-col">
                                <span className="font-semibold">{m.nama}{m.id === me.id && <span className="font-normal text-muted-foreground"> (Anda)</span>}</span>
                                <span className="text-sm text-muted-foreground">{[m.username, m.jabatan, m.unit_nama].filter(Boolean).join(' · ')}</span>
                              </div>
                            </li>
                          ))}
                        </ul>
                      )}
                    </Panel>
                  </Section>
                </>
              )}
              <Coverage data={d} />
            </div>
          </div>
        )}
      </Async>
      <BulkBar sel={sel}>
        <Button size="sm" variant="destructive" disabled={bulk.pending} onClick={async () => { if (current) await bulk.run('/peran/tetapkan', { role_id: current.id, aksi: 'cabut' }, 'dicabut perannya', sel); }}>Cabut dari peran ini</Button>
      </BulkBar>
      {bulk.dialog}
      {creating && q.data && <CreateDialog data={q.data} onClose={() => setCreating(false)} onCreated={(id) => setPick(id)} />}
      {adding && current && <AddDialog role={current} onClose={() => setAdding(false)} />}
      {removing && current && (
        <DeleteDialog open onOpenChange={(o) => !o && setRemoving(false)} title={`Hapus peran ${current.nama}?`} path={`/peran/${current.id}`} keys={KEYS} success="Peran sudah dihapus."
          description="Peran hanya dapat dihapus bila tidak ada pengguna yang memegangnya. Bila masih ada, cabut dahulu dari mereka." onDone={() => setPick(null)} />
      )}
    </Page>
  );
}

/** Nama, keterangan, dan ceklis izin satu peran. Tombol simpan muncul hanya bila ada perubahan. */
function RoleEditor({ role, data, onRemove }: { role: RoleItem; data: RolesData; onRemove: () => void }) {
  const [nama, setNama] = useState(role.nama);
  const [ringkas, setRingkas] = useState(role.ringkas);
  const [izin, setIzin] = useState<string[]>(role.terkunci ? data.katalog.map((p) => p.kode) : role.izin);
  const dirty = nama !== role.nama || ringkas !== role.ringkas || izin.length !== role.izin.length || izin.some((p) => !role.izin.includes(p));
  const save = useAction(() => api.put(`/peran/${role.id}`, { nama, ringkas, izin }), { success: `Peran ${nama} sudah disimpan. Berlaku pada tindakan pengguna berikutnya.`, keys: KEYS });
  return (
    <Section title={role.nama} action={!role.terkunci ? <Button variant="destructive" onClick={onRemove}>Hapus Peran</Button> : undefined}>
      <Card><CardContent className="flex flex-col gap-5">
        {role.terkunci ? (
          <>
            <p>{role.ringkas}</p>
            <p className="flex items-center gap-2 text-sm text-muted-foreground"><LockIcon aria-hidden className="size-4" /> Peran ini terkunci agar selalu ada yang dapat mengelola sistem.</p>
          </>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Nama peran" required>{(p) => <Input {...p} value={nama} maxLength={60} onChange={(e) => setNama(e.target.value)} />}</Field>
            <Field label="Keterangan" hint="Satu kalimat tentang tugas peran ini.">{(p) => <Textarea {...p} rows={2} value={ringkas} maxLength={300} onChange={(e) => setRingkas(e.target.value)} />}</Field>
          </div>
        )}
        <div className="flex flex-col gap-2">
          <h3 className="text-sm font-bold">Yang boleh dilakukan</h3>
          <PermissionChecklist katalog={data.katalog} kelompok={data.kelompok} value={izin} onChange={setIzin} disabled={role.terkunci} />
        </div>
        {!role.terkunci && (
          <div className="flex flex-wrap items-center justify-end gap-3">
            {dirty && <span className="text-sm text-muted-foreground">Ada perubahan yang belum disimpan.</span>}
            <Button variant="outline" disabled={!dirty || save.isPending} onClick={() => { setNama(role.nama); setRingkas(role.ringkas); setIzin(role.izin); }}>Batalkan Perubahan</Button>
            <Button disabled={!dirty || save.isPending || !nama.trim()} onClick={() => save.mutate()}>{save.isPending ? 'Menyimpan…' : 'Simpan Peran'}</Button>
          </div>
        )}
      </CardContent></Card>
    </Section>
  );
}

/** Tahap alur surat dan peran yang dapat mengerjakannya; menandai tahap yang belum punya pemegang aktif. */
function Coverage({ data }: { data: RolesData }) {
  const rows = useMemo(() => ALUR.map((a) => {
    const holders = data.peran.filter((r) => !r.terkunci && r.izin.includes(a.izin));
    return { ...a, holders, kosong: !holders.some((r) => r.anggota > 0) };
  }), [data]);
  return (
    <Section title="Peran dalam alur surat" intro="Tahap yang tidak punya pemegang akan tertahan. Admin Sistem tidak dihitung di sini; pastikan tiap tahap punya minimal satu pengguna aktif dari peran lain.">
      <ul className="flex flex-col divide-y divide-line overflow-hidden rounded-2xl border border-border bg-card shadow-(--shadow-card)">
        {rows.map((a) => (
          <li key={a.tahap} className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
            <span className="text-sm">{a.tahap}</span>
            <span className="flex flex-wrap gap-1.5">
              {a.holders.map((r) => <Badge key={r.id} tone={r.anggota ? 'accent' : 'late'}>{r.nama}</Badge>)}
              {a.kosong && <Badge tone="late">Belum ada pemegang</Badge>}
            </span>
          </li>
        ))}
      </ul>
    </Section>
  );
}

/** Peran baru: nama, keterangan, dan izin; boleh dimulai dari salinan izin peran yang sudah ada. */
function CreateDialog({ data, onClose, onCreated }: { data: RolesData; onClose: () => void; onCreated: (id: number) => void }) {
  const [nama, setNama] = useState('');
  const [ringkas, setRingkas] = useState('');
  const [izin, setIzin] = useState<string[]>(['dokumen.buka', 'kerja.lakukan']);
  const [err, setErr] = useState<string | null>(null);
  const save = useAction(() => api.post<{ id: number }>('/peran', { nama, ringkas, izin }), { success: 'Peran baru sudah dibuat. Tetapkan ke pengguna lewat tombol Tambah Pengguna.', keys: KEYS, onDone: (r) => { onCreated(r.id); onClose(); } });
  return (
    <ActionDialog open onOpenChange={(o) => !o && onClose()} title="Buat peran baru" error={err || save.error?.message} confirmLabel="Buat Peran" pending={save.isPending}
      onConfirm={() => { if (!nama.trim()) return setErr('Nama peran wajib diisi.'); if (!izin.length) return setErr('Centang minimal satu izin.'); setErr(null); save.mutate(); }}>
      <div className="flex flex-col gap-5">
        <Field label="Nama peran" required>{(p) => <Input {...p} value={nama} maxLength={60} onChange={(e) => setNama(e.target.value)} />}</Field>
        <Field label="Keterangan" hint="Satu kalimat tentang tugas peran ini.">{(p) => <Textarea {...p} rows={2} value={ringkas} maxLength={300} onChange={(e) => setRingkas(e.target.value)} />}</Field>
        <Field label="Mulai dari izin peran" hint="Menyalin centang dari peran yang ada; setelah itu bebas diubah.">
          {(p) => (
            <NativeSelect {...p} defaultValue="" onChange={(e) => { const src = data.peran.find((r) => String(r.id) === e.target.value); if (src) setIzin(src.terkunci ? data.katalog.map((x) => x.kode) : src.izin); }}>
              <option value="">Tidak menyalin</option>
              {data.peran.filter((r) => !r.terkunci).map((r) => <option key={r.id} value={r.id}>{r.nama}</option>)}
            </NativeSelect>
          )}
        </Field>
        <PermissionChecklist katalog={data.katalog} kelompok={data.kelompok} value={izin} onChange={setIzin} />
      </div>
    </ActionDialog>
  );
}

/** Pilih pengguna aktif yang belum memegang peran ini, lalu tambahkan. Peran lama mereka tidak berubah. */
function AddDialog({ role, onClose }: { role: RoleItem; onClose: () => void }) {
  const users = useUserOptions();
  const [q, setQ] = useState('');
  const [chosen, setChosen] = useState<number[]>([]);
  const [err, setErr] = useState('');
  const bulk = useBulkAction(KEYS, (id) => (users.data || []).find((u) => u.id === id)?.nama || `Pengguna ${id}`);
  const list = useMemo(() => (users.data || []).filter((u) => !u.roles.some((r) => r.kode === role.kode) && `${u.nama} ${u.username} ${u.jabatan || ''}`.toLowerCase().includes(q.toLowerCase())), [users.data, role.kode, q]);
  const sel = { selected: chosen, count: chosen.length, clear: () => setChosen([]) } as unknown as Parameters<typeof bulk.run>[3];
  return (
    <>
      <ActionDialog open onOpenChange={(o) => !o && onClose()} title={`Tambah pengguna ke ${role.nama}`} error={err} confirmLabel={`Tambahkan ${chosen.length || ''} pengguna`.replace('  ', ' ')} pending={bulk.pending}
        description="Peran ini ditambahkan ke peran yang sudah mereka pegang; izinnya digabung."
        onConfirm={async () => { if (!chosen.length) return setErr('Pilih minimal satu pengguna.'); setErr(''); if (await bulk.run('/peran/tetapkan', { role_id: role.id, aksi: 'tambah' }, 'ditambahkan', sel)) onClose(); }}>
        <SearchForm value={q} onSearch={setQ} label="Cari pengguna" placeholder="Nama, nama pengguna, atau jabatan" />
        <ul className="flex max-h-72 flex-col divide-y divide-line overflow-auto rounded-xl border border-border">
          {users.isPending ? <li className="p-3 text-sm text-muted-foreground">Memuat…</li> : list.length === 0 ? <li className="p-3 text-sm text-muted-foreground">Tidak ada pengguna yang cocok.</li> : list.map((u) => (
            <li key={u.id}>
              <label className="flex min-h-11 cursor-pointer items-center gap-3 px-3 py-2 text-sm hover:bg-muted">
                <Checkbox checked={chosen.includes(u.id)} onCheckedChange={() => setChosen((c) => (c.includes(u.id) ? c.filter((x) => x !== u.id) : [...c, u.id]))} />
                <span className="flex min-w-0 flex-col"><span className="font-semibold">{u.nama}</span><span className="text-muted-foreground">{u.roles.map((r) => r.nama).join(', ') || 'Tanpa peran'}{u.unit_nama ? ` · ${u.unit_nama}` : ''}</span></span>
              </label>
            </li>
          ))}
        </ul>
      </ActionDialog>
      {bulk.dialog}
    </>
  );
}

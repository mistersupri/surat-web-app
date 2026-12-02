'use client';
import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { UserPlusIcon } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { NativeSelect } from '@/components/ui/input';
import { ActionDialog } from '@/components/app/action-dialog';
import { BulkBar, SelectAll, SelectRow, useBulkAction, useSelection } from '@/components/app/bulk';
import { Field } from '@/components/app/form-field';
import { SearchForm } from '@/components/app/list-controls';
import { Page, PageHeader, Panel, Section } from '@/components/app/page';
import { Async, Empty } from '@/components/app/states';
import { useUser } from '@/components/app/user-context';
import { ROLE_LABEL, ROLES, type Role } from '@/domain/roles';
import { useUserOptions } from '@/features/letters-in/api';
import { api } from '@/lib/api-client';
import { cn } from '@/lib/utils';

interface Member { id: number; username: string; nama: string; jabatan: string | null; unit_nama: string | null }
interface RoleInfo { role: Role; label: string; ringkas: string; kemampuan: string[]; anggota: Member[] }
const KEYS = ['peran', 'users', 'user-options'];

/** Alur surat dan peran yang memegang tiap tahap, supaya admin tahu peran mana yang perlu terisi. */
const ALUR: { tahap: string; peran: Role[] }[] = [
  { tahap: 'Mencatat surat masuk, mengajukan, dan merevisi', peran: ['tu'] },
  { tahap: 'Meninjau surat masuk (setuju atau revisi)', peran: ['penaklik'] },
  { tahap: 'Membuat dan mengunggah surat disposisi, menyerahkannya ke pejabat', peran: ['tu', 'penaklik', 'pimpinan'] },
  { tahap: 'Menerima disposisi, meneruskan ke seksi, menugaskan', peran: ['pejabat'] },
  { tahap: 'Mengerjakan tugas dan mengunggah surat keluar', peran: ['pelaksana', 'pejabat'] },
  { tahap: 'Memeriksa surat keluar dari seksi', peran: ['penaklik'] },
  { tahap: 'Memeriksa dan memaraf surat keluar', peran: ['pejabat', 'pimpinan'] },
  { tahap: 'Menerima surat fisik untuk ditandatangani kepala instansi, mengunggah hasilnya', peran: ['sekretaris', 'tu'] },
];

/**
 * Peran dan penetapannya ke pengguna. Satu pengguna memegang satu peran, jadi menambahkan seseorang ke peran
 * berarti memindahkannya dari peran lamanya. Perubahan berlaku seketika; pengguna yang dipindah masuk ulang.
 */
export function RolesPage() {
  const me = useUser();
  const q = useQuery({ queryKey: ['peran'], queryFn: () => api.get<RoleInfo[]>('/peran') });
  const [pick, setPick] = useState<Role>('penaklik');
  const [adding, setAdding] = useState(false);
  const [moving, setMoving] = useState(false);
  const [target, setTarget] = useState<Role>('pelaksana');
  const current = q.data?.find((r) => r.role === pick);
  const members = current?.anggota || [];
  const sel = useSelection(members.filter((m) => m.id !== me.id).map((m) => m.id), pick);
  const bulk = useBulkAction(KEYS, (id) => members.find((m) => m.id === id)?.nama || `Pengguna ${id}`);
  return (
    <Page wide>
      <PageHeader title="Peran" intro="Peran menentukan apa yang dapat dilakukan pengguna dalam alur surat. Pilih peran, lalu tambahkan atau pindahkan pengguna ke dalamnya." />
      <Async q={q} isEmpty={() => false}>
        {(d) => (
          <div className="grid gap-6 lg:grid-cols-[320px_minmax(0,1fr)]">
            <nav aria-label="Daftar peran" className="flex flex-col gap-2">
              {d.map((r) => (
                <button key={r.role} type="button" aria-pressed={pick === r.role} onClick={() => setPick(r.role)}
                  className={cn('flex min-h-14 w-full cursor-pointer flex-col gap-0.5 rounded-2xl border px-4 py-3 text-left transition-colors', pick === r.role ? 'border-primary bg-primary-soft' : 'border-border bg-card hover:bg-muted')}>
                  <span className="flex items-center justify-between gap-2 font-semibold">{r.label}<Badge tone={r.anggota.length ? 'neutral' : 'warn'}>{r.anggota.length} pengguna</Badge></span>
                  <span className="text-sm text-muted-foreground">{r.ringkas}</span>
                </button>
              ))}
            </nav>

            <div className="flex min-w-0 flex-col gap-6">
              {current && (
                <>
                  <Section title={current.label} action={<Button onClick={() => setAdding(true)}><UserPlusIcon aria-hidden /> Tambah Pengguna ke Peran</Button>}>
                    <Card><CardContent className="flex flex-col gap-3">
                      <p>{current.ringkas}</p>
                      <h3 className="text-sm font-bold">Yang dapat dilakukan</h3>
                      <ul className="list-disc pl-5 text-sm">{current.kemampuan.map((k) => <li key={k}>{k}</li>)}</ul>
                    </CardContent></Card>
                  </Section>
                  <Section title={`Anggota (${members.length})`}>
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
              <Section title="Peran dalam alur surat" intro="Tahap yang tidak punya pemegang peran akan tertahan. Pastikan setiap tahap punya minimal satu pengguna aktif.">
                <ul className="flex flex-col divide-y divide-line overflow-hidden rounded-2xl border border-border bg-card shadow-(--shadow-card)">
                  {ALUR.map((a) => {
                    const kosong = a.peran.every((p) => !d.find((r) => r.role === p)?.anggota.length);
                    return (
                      <li key={a.tahap} className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                        <span className="text-sm">{a.tahap}</span>
                        <span className="flex flex-wrap gap-1.5">{a.peran.map((p) => <Badge key={p} tone={d.find((r) => r.role === p)?.anggota.length ? 'accent' : 'late'}>{ROLE_LABEL[p]}</Badge>)}{kosong && <Badge tone="late">Belum ada pemegang</Badge>}</span>
                      </li>
                    );
                  })}
                </ul>
              </Section>
            </div>
          </div>
        )}
      </Async>
      <BulkBar sel={sel}><Button size="sm" onClick={() => { setTarget(ROLES.find((r) => r !== pick && r !== 'superadmin') || 'pelaksana'); setMoving(true); }}>Pindahkan ke peran lain</Button></BulkBar>
      {bulk.dialog}
      {moving && (
        <ActionDialog open onOpenChange={(o) => !o && setMoving(false)} title={`Pindahkan ${sel.count} pengguna dari ${ROLE_LABEL[pick]}`} confirmLabel="Pindahkan" pending={bulk.pending}
          description="Mereka keluar dari semua perangkat dan masuk kembali dengan peran barunya."
          onConfirm={async () => { if (await bulk.run('/peran/tetapkan', { role: target }, 'dipindahkan', sel)) setMoving(false); }}>
          <Field label="Peran baru" required>{(p) => <NativeSelect {...p} value={target} onChange={(e) => setTarget(e.target.value as Role)}>{ROLES.filter((r) => r !== pick).map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}</NativeSelect>}</Field>
        </ActionDialog>
      )}
      {adding && <AddDialog role={pick} onClose={() => setAdding(false)} />}
    </Page>
  );
}

/** Pilih pengguna aktif yang belum memegang peran ini, lalu tetapkan. */
function AddDialog({ role, onClose }: { role: Role; onClose: () => void }) {
  const users = useUserOptions();
  const [q, setQ] = useState('');
  const [chosen, setChosen] = useState<number[]>([]);
  const [err, setErr] = useState('');
  const bulk = useBulkAction(KEYS, (id) => (users.data || []).find((u) => u.id === id)?.nama || `Pengguna ${id}`);
  const list = useMemo(() => (users.data || []).filter((u) => u.role !== role && `${u.nama} ${u.username} ${u.jabatan || ''}`.toLowerCase().includes(q.toLowerCase())), [users.data, role, q]);
  const sel = { selected: chosen, count: chosen.length, clear: () => setChosen([]) } as unknown as Parameters<typeof bulk.run>[3];
  return (
    <>
      <ActionDialog open onOpenChange={(o) => !o && onClose()} title={`Tambah pengguna ke ${ROLE_LABEL[role]}`} error={err} confirmLabel={`Tetapkan ${chosen.length || ''} pengguna`.replace('  ', ' ')} pending={bulk.pending}
        description="Pengguna yang dipilih berpindah dari peran lamanya ke peran ini."
        onConfirm={async () => { if (!chosen.length) return setErr('Pilih minimal satu pengguna.'); setErr(''); if (await bulk.run('/peran/tetapkan', { role }, 'ditetapkan', sel)) onClose(); }}>
        <SearchForm value={q} onSearch={setQ} label="Cari pengguna" placeholder="Nama, nama pengguna, atau jabatan" />
        <ul className="flex max-h-72 flex-col divide-y divide-line overflow-auto rounded-xl border border-border">
          {users.isPending ? <li className="p-3 text-sm text-muted-foreground">Memuat…</li> : list.length === 0 ? <li className="p-3 text-sm text-muted-foreground">Tidak ada pengguna yang cocok.</li> : list.map((u) => (
            <li key={u.id}>
              <label className="flex min-h-11 cursor-pointer items-center gap-3 px-3 py-2 text-sm hover:bg-muted">
                <Checkbox checked={chosen.includes(u.id)} onCheckedChange={() => setChosen((c) => (c.includes(u.id) ? c.filter((x) => x !== u.id) : [...c, u.id]))} />
                <span className="flex min-w-0 flex-col"><span className="font-semibold">{u.nama}</span><span className="text-muted-foreground">{ROLE_LABEL[u.role as Role]}{u.unit_nama ? ` · ${u.unit_nama}` : ''}</span></span>
              </label>
            </li>
          ))}
        </ul>
      </ActionDialog>
      {bulk.dialog}
    </>
  );
}

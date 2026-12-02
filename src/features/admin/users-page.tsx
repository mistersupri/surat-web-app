'use client';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { PlusIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { BulkBar, SelectAll, SelectRow, useBulkAction, useSelection } from '@/components/app/bulk';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { Input, NativeSelect } from '@/components/ui/input';
import { ActionDialog } from '@/components/app/action-dialog';
import { Field } from '@/components/app/form-field';
import { FilterButtons, SearchForm } from '@/components/app/list-controls';
import { ExportMenu, ImportButton, PagerFull, SortHead } from '@/components/app/data-table';
import { Page, PageHeader, Panel } from '@/components/app/page';
import { Async, Empty } from '@/components/app/states';
import { useAction } from '@/components/app/use-action';
import { useListState } from '@/components/app/use-list-state';
import { useUser } from '@/components/app/user-context';
import { cn } from '@/lib/utils';
import { DeleteDialog } from '@/components/app/delete-dialog';
import { useUnits } from '@/features/letters-in/api';
import { useRoles } from './roles-api';
import { api, qs } from '@/lib/api-client';

interface UserRow { id: number; username: string; nama: string; nip: string | null; pangkat: string | null; jabatan: string | null; email: string | null; roles: { id: number; kode: string; nama: string }[]; unit_id: number | null; unit_nama: string | null; aktif: boolean }
interface UserPage { items: UserRow[]; total: number; page: number; pageSize: number }
type View = 'aktif' | 'nonaktif' | 'semua';

const KEYS = ['users', 'user-options', 'peran'];
const roleNames = (u: UserRow) => u.roles.map((r) => r.nama).join(', ') || 'Tanpa peran';

export function UsersPage() {
  const me = useUser();
  const ls = useListState<View>('aktif', { sort: 'nama', dir: 'asc' });
  const { view, q, page, size, sort, dir, set } = ls;
  const params = { q, page, pageSize: size, sort, dir, aktif: view === 'aktif' ? '1' : view === 'nonaktif' ? '0' : '' };
  const [edit, setEdit] = useState<UserRow | 'baru' | null>(null);
  const [confirm, setConfirm] = useState<boolean | null>(null);
  const [del, setDel] = useState<UserRow | 'banyak' | null>(null);
  const list = useQuery({
    queryKey: ['users', params],
    queryFn: () => api.get<UserPage>(`/users${qs(params)}`),
    placeholderData: (p) => p,
  });
  const rows = list.data?.items || [];
  const sel = useSelection(rows.filter((u) => u.id !== me.id).map((u) => u.id), `${view}|${q}|${page}`);
  const bulk = useBulkAction(KEYS, (id) => rows.find((u) => u.id === id)?.nama || `Pengguna ${id}`);
  return (
    <Page wide>
      <PageHeader title="Pengguna" intro="Orang yang dapat masuk ke aplikasi ini, beserta perannya.">
        <ImportButton path="/users/impor" title="Impor pengguna dari Excel" desc="Peran ditulis dengan kode atau namanya (lihat menu Peran); beberapa peran dipisah koma. Kode unit harus sudah ada." keys={KEYS} />
        <ExportMenu path="/users" params={params} />
        <Button onClick={() => setEdit('baru')}><PlusIcon aria-hidden /> Tambah Pengguna</Button>
      </PageHeader>
      <Panel>
      <div className="flex flex-col gap-3 border-b border-line p-4 lg:flex-row lg:items-center lg:justify-between">
        <FilterButtons label="Tampilkan" value={view} onChange={(v) => set({ tampil: v })} options={[{ value: 'aktif', label: 'Aktif' }, { value: 'nonaktif', label: 'Dinonaktifkan' }, { value: 'semua', label: 'Semua' }]} />
        <SearchForm value={q} onSearch={(v) => set({ q: v })} label="Cari pengguna" placeholder="Nama, NIP, atau nama pengguna" className="sm:w-80" />
      </div>
      <Async q={list} isEmpty={(d) => d.items.length === 0} empty={<div className="p-4"><Empty title="Tidak ada pengguna yang cocok" /></div>}>
        {(d) => (
          <div className="flex flex-col">
            <div>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-12 pl-5"><SelectAll sel={sel} /></TableHead>
                    <SortHead col="nama" ls={ls}>Nama</SortHead>
                    <SortHead col="role" ls={ls} className="hidden md:table-cell">Peran</SortHead>
                    <SortHead col="unit" ls={ls} className="hidden lg:table-cell">Unit kerja</SortHead>
                    <TableHead className="hidden sm:table-cell">Status</TableHead>
                    <TableHead className="text-right"><span className="sr-only">Tindakan</span></TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {d.items.map((u) => (
                    <TableRow key={u.id} data-state={sel.has(u.id) ? 'selected' : undefined}>
                      <TableCell className="pl-5">{u.id !== me.id ? <SelectRow sel={sel} id={u.id} label={u.nama} /> : null}</TableCell>
                      <TableCell>
                        <span className="block font-semibold">{u.nama}{u.id === me.id && <span className="font-normal text-muted-foreground"> (Anda)</span>}</span>
                        <span className="block text-muted-foreground">{u.username}{u.jabatan ? ` · ${u.jabatan}` : ''}</span>
                        <span className="block text-muted-foreground md:hidden">{roleNames(u)}</span>
                      </TableCell>
                      <TableCell className="hidden md:table-cell"><span className="flex flex-wrap gap-1">{u.roles.length ? u.roles.map((r) => <Badge key={r.id} tone="neutral">{r.nama}</Badge>) : <Badge tone="warn">Tanpa peran</Badge>}</span></TableCell>
                      <TableCell className="hidden lg:table-cell">{u.unit_nama || '-'}</TableCell>
                      <TableCell className="hidden sm:table-cell">{u.aktif ? <Badge tone="ok">Aktif</Badge> : <Badge tone="late">Dinonaktifkan</Badge>}</TableCell>
                      <TableCell className="text-right">
                        <span className="inline-flex gap-2">
                          <Button variant="outline" size="sm" onClick={() => setEdit(u)} aria-label={`Ubah ${u.nama}`}>Ubah</Button>
                          {u.id !== me.id && <Button variant="destructive" size="sm" onClick={() => setDel(u)} aria-label={`Hapus ${u.nama}`}>Hapus</Button>}
                        </span>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            <div className="border-t border-line p-4"><PagerFull page={d.page} pageSize={d.pageSize} total={d.total} onPage={(p) => set({ halaman: p })} onSize={(n) => set({ baris: n })} /></div>
          </div>
        )}
      </Async>
      </Panel>
      <BulkBar sel={sel}>
        <Button size="sm" variant="outline" onClick={() => setConfirm(true)}>Aktifkan</Button>
        <Button size="sm" variant="destructive" onClick={() => setConfirm(false)}>Nonaktifkan</Button>
        <Button size="sm" variant="destructive" onClick={() => setDel('banyak')}>Hapus</Button>
      </BulkBar>
      {bulk.dialog}
      {del && del !== 'banyak' && (
        <DeleteDialog open onOpenChange={(o) => !o && setDel(null)} title={`Hapus akun ${del.nama}?`} path={`/users/${del.id}`} keys={KEYS} success="Akun sudah dihapus."
          description="Akun hanya dapat dihapus bila belum pernah dipakai bekerja. Bila sudah punya riwayat, nonaktifkan saja agar riwayatnya tetap utuh." />
      )}
      {del === 'banyak' && (
        <ActionDialog open onOpenChange={(o) => !o && setDel(null)} danger title={`Hapus ${sel.count} akun?`} confirmLabel="Hapus Akun" pending={bulk.pending}
          description="Hanya akun yang belum punya riwayat yang terhapus. Sisanya dilaporkan, dan dapat dinonaktifkan."
          onConfirm={async () => { if (await bulk.run('/users/bulk/hapus', {}, 'dihapus', sel)) setDel(null); }} />
      )}
      {confirm !== null && (
        <ActionDialog open onOpenChange={(o) => !o && setConfirm(null)} title={`${confirm ? 'Aktifkan' : 'Nonaktifkan'} ${sel.count} pengguna?`}
          confirmLabel={confirm ? 'Aktifkan' : 'Nonaktifkan'} danger={!confirm} pending={bulk.pending}
          description={confirm ? 'Mereka dapat masuk lagi dengan kata sandi lama.' : 'Mereka langsung dikeluarkan dari semua perangkat dan tidak dapat masuk.'}
          onConfirm={async () => { if (await bulk.run('/users/bulk/aktif', { aktif: confirm }, confirm ? 'diaktifkan' : 'dinonaktifkan', sel)) setConfirm(null); }} />
      )}
      {edit && <UserDialog user={edit === 'baru' ? null : edit} onClose={() => setEdit(null)} />}
    </Page>
  );
}

function UserDialog({ user, onClose }: { user: UserRow | null; onClose: () => void }) {
  const me = useUser();
  const units = useUnits();
  const [v, setV] = useState({
    nama: user?.nama || '', username: user?.username || '', nip: user?.nip || '', pangkat: user?.pangkat || '', jabatan: user?.jabatan || '',
    email: user?.email || '', unit_id: user?.unit_id ? String(user.unit_id) : '', aktif: user?.aktif ?? true, password: '',
  });
  const [err, setErr] = useState<string | null>(null);
  const roles = useRoles();
  const [roleIds, setRoleIds] = useState<number[]>(user?.roles.map((r) => r.id) ?? []);
  const self = user?.id === me.id;
  const save = useAction(
    () => {
      const body = { ...v, role_ids: roleIds, unit_id: v.unit_id ? Number(v.unit_id) : null, password: v.password || undefined };
      return user ? api.put(`/users/${user.id}`, body) : api.post('/users', body);
    },
    { success: user ? 'Data pengguna sudah disimpan.' : 'Pengguna baru sudah ditambahkan. Beri tahu nama pengguna dan kata sandi awalnya.', keys: KEYS, onDone: onClose },
  );
  const put = <K extends keyof typeof v>(k: K) => (e: { target: { value: string } }) => setV((s) => ({ ...s, [k]: e.target.value }));
  const confirm = () => {
    if (!v.nama.trim()) return setErr('Nama wajib diisi.');
    if (!user && !v.username.trim()) return setErr('Nama pengguna wajib diisi.');
    if (!roleIds.length) return setErr('Pilih minimal satu peran.');
    if (!user && v.password.length < 8) return setErr('Kata sandi awal minimal 8 huruf atau angka.');
    if (user && v.password && v.password.length < 8) return setErr('Kata sandi baru minimal 8 huruf atau angka.');
    setErr(null);
    save.mutate();
  };
  return (
    <ActionDialog open onOpenChange={(o) => !o && onClose()} title={user ? `Ubah data ${user.nama}` : 'Tambah pengguna baru'}
      error={err || save.error?.message} confirmLabel={user ? 'Simpan Perubahan' : 'Tambah Pengguna'} pending={save.isPending} onConfirm={confirm}>
      <div className="flex flex-col gap-5">
        <Field label="Nama lengkap" required>{(p) => <Input {...p} value={v.nama} onChange={put('nama')} />}</Field>
        {!user && <Field label="Nama pengguna" required hint="Dipakai untuk masuk. Huruf kecil tanpa spasi, misalnya budi.santoso.">{(p) => <Input {...p} value={v.username} autoCapitalize="none" onChange={put('username')} />}</Field>}
        <fieldset className="flex min-w-0 flex-col gap-1.5">
          <legend className="mb-1 text-sm font-semibold">Peran <span className="font-normal text-muted-foreground">(wajib, boleh lebih dari satu)</span></legend>
          {roles.isPending ? <p className="text-sm text-muted-foreground">Memuat daftar peran…</p> : roles.data?.peran.map((r) => (
            <label key={r.id} className={cn('flex min-h-11 cursor-pointer items-start gap-3 rounded-xl border border-border bg-card px-3.5 py-2.5 text-sm transition-colors duration-150 hover:bg-muted sm:min-h-10', roleIds.includes(r.id) && 'border-primary bg-primary-soft')}>
              <Checkbox className="mt-0.5" checked={roleIds.includes(r.id)} onCheckedChange={() => setRoleIds((c) => (c.includes(r.id) ? c.filter((x) => x !== r.id) : [...c, r.id]))} />
              <span className="flex min-w-0 flex-col"><span className="font-semibold">{r.nama}</span>{r.ringkas && <span className="text-muted-foreground">{r.ringkas}</span>}</span>
            </label>
          ))}
          <p className="text-sm text-muted-foreground">Izin dari semua peran yang dicentang digabung. Atur isi tiap peran di menu Peran.</p>
        </fieldset>
        <Field label="Unit kerja">
          {(p) => <NativeSelect {...p} value={v.unit_id} onChange={put('unit_id') as never}><option value="">Tanpa unit</option>{units.data?.filter((u) => u.aktif && u.internal).map((u) => <option key={u.id} value={u.id}>{u.nama}</option>)}</NativeSelect>}
        </Field>
        <Field label="Jabatan">{(p) => <Input {...p} value={v.jabatan} onChange={put('jabatan')} />}</Field>
        <Field label="NIP">{(p) => <Input {...p} inputMode="numeric" value={v.nip} onChange={put('nip')} />}</Field>
        <Field label="Pangkat atau golongan">{(p) => <Input {...p} value={v.pangkat} onChange={put('pangkat')} />}</Field>
        <Field label="Email">{(p) => <Input {...p} type="email" value={v.email} onChange={put('email')} />}</Field>
        <Field label={user ? 'Kata sandi baru' : 'Kata sandi awal'} required={!user} hint={user ? 'Isi hanya bila pengguna lupa kata sandinya. Ia akan dikeluarkan dari semua perangkat.' : 'Minimal 8 huruf atau angka. Minta pengguna menggantinya setelah masuk pertama kali.'}>
          {(p) => <Input {...p} type="text" autoComplete="new-password" value={v.password} onChange={put('password')} />}
        </Field>
        {user && !self && (
          <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-md border border-border px-3 text-sm">
            <Checkbox checked={v.aktif} onCheckedChange={(c) => setV((s) => ({ ...s, aktif: c === true }))} />
            Akun aktif (hilangkan centang untuk melarang orang ini masuk)
          </label>
        )}
        {self && <p className="text-muted-foreground">Ini akun Anda sendiri: status aktifnya tidak dapat diubah, dan peran yang memberi izin admin tidak dapat dilepas.</p>}
      </div>
    </ActionDialog>
  );
}

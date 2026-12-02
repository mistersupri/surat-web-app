/** Peran dan kebijakan akses. Murni: tidak tahu database maupun HTTP. Izin ada di `permissions.ts`. */
import { PERMISSIONS, isPermission, type Permission } from './permissions';

export { PERMISSIONS, type Permission } from './permissions';

export interface RoleRef { kode: string; nama: string }

/** Pengguna yang sedang bertindak. `permissions` adalah gabungan izin dari semua perannya. */
export interface Actor {
  id: number;
  username: string;
  nama: string;
  roles: RoleRef[];
  permissions: readonly Permission[];
  unit_id: number | null;
  unit_nama?: string | null;
  nip?: string | null;
  jabatan?: string | null;
  email?: string | null;
}

type Holder = { permissions: readonly string[] };

/** Benar bila pengguna memegang salah satu izin yang disebut. */
export const has = (u: Holder, ...izin: Permission[]) => izin.some((p) => u.permissions.includes(p));
/** Benar bila pengguna memegang peran dengan kode itu. */
export const hasRole = (u: { roles: readonly RoleRef[] }, ...kode: string[]) => u.roles.some((r) => kode.includes(r.kode));

/** Baris peran dari database: izin peran terkunci (Admin Sistem) selalu semua izin yang ada. */
export interface RoleRow { kode: string; nama: string; izin: string[]; terkunci?: boolean }

/** Gabungkan peran-peran seorang pengguna menjadi daftar peran dan himpunan izin. */
export function foldRoles(rows: readonly RoleRow[] | null | undefined): { roles: RoleRef[]; permissions: Permission[] } {
  const set = new Set<Permission>();
  for (const r of rows || []) for (const p of r.terkunci ? PERMISSIONS : r.izin) if (isPermission(p)) set.add(p);
  return { roles: (rows || []).map((r) => ({ kode: r.kode, nama: r.nama })), permissions: PERMISSIONS.filter((p) => set.has(p)) };
}

export const roleLabel = (roles: readonly RoleRef[]) => roles.map((r) => r.nama).join(', ') || 'Tanpa peran';

export const can = {
  manageIn: (u: Holder) => has(u, 'masuk.catat'),
  /** Mencatat dan menyerahkan surat disposisi kepada pejabat/koordinator. */
  dispose: (u: Holder) => has(u, 'masuk.disposisi', 'masuk.putuskan'),
  /** Meninjau surat masuk dan memeriksa surat keluar dari seksi. */
  tinjau: (u: Holder) => has(u, 'surat.tinjau'),
  /** Memeriksa dan memaraf surat keluar. */
  paraf: (u: Holder) => has(u, 'keluar.paraf'),
  /** Mengunggah surat keluar yang sudah ditandatangani kepala instansi dan menyatakannya selesai. */
  ttd: (u: Holder) => has(u, 'keluar.ttd'),
  assign: (u: Holder) => has(u, 'tugas.tugaskan', 'masuk.putuskan'),
  writeOut: (u: Holder) => has(u, 'keluar.tulis'),
  approve: (u: Holder) => has(u, 'masuk.putuskan'),
  review: (u: Holder) => has(u, 'keluar.paraf'),
  admin: (u: Holder) => has(u, 'admin'),
  audit: (u: Holder) => has(u, 'audit.lihat'),
  report: (u: Holder) => has(u, 'laporan.lihat'),
  archive: (u: Holder) => has(u, 'arsip.kelola'),
  work: (u: Holder) => has(u, 'kerja.lakukan'),
  ocr: (u: Holder) => has(u, 'masuk.catat'),
  /** Membuka berkas dan lampiran surat. */
  openFiles: (u: Holder) => has(u, 'dokumen.buka'),
  /** Mewakili unit kerja: menerima disposisi unit dan melihat surat unitnya. */
  unitHead: (u: Holder) => has(u, 'unit.kepala'),
  /** Mencatat konfirmasi pada surat mana pun, bukan hanya yang tugasnya dipegang. */
  confirmAny: (u: Holder) => has(u, 'konfirmasi.semua'),
  finishIn: (u: Holder) => has(u, 'masuk.selesaikan'),
  /** Melacak surat lewat kode QR (melihat) dan mengatur kodenya. */
  track: (u: Holder) => has(u, 'masuk.catat', 'masuk.putuskan'),
  /** Mengelola surat keluar milik orang lain. */
  manageOut: (u: Holder) => has(u, 'keluar.kelola'),
  /** Mencatat surat keluar lama yang sudah bertanda tangan. */
  recordOld: (u: Holder) => has(u, 'keluar.catat_lama'),
  signer: (u: Holder) => has(u, 'keluar.penandatangan'),
  assignable: (u: Holder) => has(u, 'tugas.dapat_ditugasi'),
};

/** Bentuk pengguna yang dikirim ke klien. */
export interface PublicUser {
  id: number;
  username: string;
  nama: string;
  nip: string | null;
  jabatan: string | null;
  roles: RoleRef[];
  roleLabel: string;
  permissions: Permission[];
  unitId: number | null;
  unitNama: string | null;
  email: string | null;
}

export const toPublicUser = (u: Actor): PublicUser => ({
  id: u.id,
  username: u.username,
  nama: u.nama,
  nip: u.nip ?? null,
  jabatan: u.jabatan ?? null,
  roles: u.roles,
  roleLabel: roleLabel(u.roles),
  permissions: [...u.permissions],
  unitId: u.unit_id,
  unitNama: u.unit_nama ?? null,
  email: u.email ?? null,
});

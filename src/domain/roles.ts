/** Peran dan kebijakan akses. Murni: tidak tahu database maupun HTTP. */

export const ROLES = ['superadmin', 'tu', 'penaklik', 'pimpinan', 'sekretaris', 'pejabat', 'pelaksana', 'viewer'] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_LABEL: Record<Role, string> = {
  superadmin: 'Admin Sistem',
  tu: 'Tata Usaha',
  penaklik: 'Penaklik',
  pimpinan: 'Pimpinan',
  sekretaris: 'Sekretaris Pimpinan',
  pejabat: 'Pejabat / Koordinator',
  pelaksana: 'Pelaksana',
  viewer: 'Pemantau',
};

/** Pengguna yang sedang bertindak. */
export interface Actor {
  id: number;
  username: string;
  nama: string;
  role: Role;
  unit_id: number | null;
  unit_nama?: string | null;
  nip?: string | null;
  jabatan?: string | null;
  email?: string | null;
}

export const is = (u: Pick<Actor, 'role'>, ...roles: Role[]) => roles.includes(u.role);

/** Peran yang melihat semua surat masuk. Viewer hanya yang tidak rahasia. */
export const SEES_ALL_IN: Role[] = ['superadmin', 'tu', 'penaklik', 'pimpinan', 'sekretaris'];
export const SEES_ALL_OUT: Role[] = ['superadmin', 'tu', 'penaklik', 'pimpinan', 'sekretaris'];

export const can = {
  manageIn: (u: Pick<Actor, 'role'>) => is(u, 'superadmin', 'tu'),
  /** Mencatat dan menyerahkan surat disposisi kepada pejabat/koordinator (pimpinan memutuskan, TU/penaklik mencatat). */
  dispose: (u: Pick<Actor, 'role'>) => is(u, 'superadmin', 'pimpinan', 'penaklik', 'tu'),
  /** Meninjau surat masuk dan memeriksa surat keluar dari seksi. */
  tinjau: (u: Pick<Actor, 'role'>) => is(u, 'superadmin', 'penaklik'),
  /** Memeriksa dan memaraf surat keluar. */
  paraf: (u: Pick<Actor, 'role'>) => is(u, 'superadmin', 'pimpinan', 'pejabat'),
  /** Mengunggah surat keluar yang sudah ditandatangani kepala instansi dan menyatakannya selesai. */
  ttd: (u: Pick<Actor, 'role'>) => is(u, 'superadmin', 'tu', 'sekretaris'),
  assign: (u: Pick<Actor, 'role'>) => is(u, 'superadmin', 'pimpinan', 'pejabat'),
  writeOut: (u: Pick<Actor, 'role'>) => is(u, 'superadmin', 'tu', 'pejabat', 'pelaksana'),
  approve: (u: Pick<Actor, 'role'>) => is(u, 'superadmin', 'pimpinan'),
  review: (u: Pick<Actor, 'role'>) => is(u, 'superadmin', 'pimpinan', 'pejabat'),
  admin: (u: Pick<Actor, 'role'>) => is(u, 'superadmin'),
  audit: (u: Pick<Actor, 'role'>) => is(u, 'superadmin', 'pimpinan'),
  report: (u: Pick<Actor, 'role'>) => !is(u, 'pelaksana'),
  archive: (u: Pick<Actor, 'role'>) => is(u, 'superadmin', 'tu', 'penaklik'),
  work: (u: Pick<Actor, 'role'>) => !is(u, 'viewer'),
  ocr: (u: Pick<Actor, 'role'>) => is(u, 'superadmin', 'tu'),
};

/** Bentuk pengguna yang dikirim ke klien. */
export interface PublicUser {
  id: number;
  username: string;
  nama: string;
  nip: string | null;
  jabatan: string | null;
  role: Role;
  roleLabel: string;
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
  role: u.role,
  roleLabel: ROLE_LABEL[u.role],
  unitId: u.unit_id,
  unitNama: u.unit_nama ?? null,
  email: u.email ?? null,
});

/** Penjelasan peran untuk halaman Peran: tugas dalam alur surat dan hal yang boleh dilakukan. */
export const ROLE_INFO: Record<Role, { ringkas: string; kemampuan: string[] }> = {
  superadmin: { ringkas: 'Mengelola seluruh sistem, pengguna, dan data referensi.', kemampuan: ['Semua tindakan pada alur surat', 'Mengelola pengguna, peran, unit kerja, referensi, pengaturan, cadangan', 'Menghapus permanen data di tempat sampah'] },
  tu: { ringkas: 'Mencatat surat masuk, mengunggah surat disposisi, dan mengelola arsip.', kemampuan: ['Mencatat dan mengubah surat masuk, mengajukannya untuk ditinjau', 'Mengunggah surat disposisi dan menyerahkannya kepada pejabat/koordinator', 'Mencatat surat keluar yang sudah ditandatangani', 'Mengunggah surat keluar bertanda tangan', 'Mengelola instansi, klasifikasi arsip, dan berkas arsip'] },
  penaklik: { ringkas: 'Meninjau surat masuk dan memeriksa surat keluar dari seksi.', kemampuan: ['Menyetujui surat masuk atau meminta revisi', 'Memeriksa surat keluar dari seksi: setujui atau minta revisi', 'Melihat seluruh surat masuk dan keluar', 'Mengelola berkas arsip'] },
  pimpinan: { ringkas: 'Memutuskan disposisi dan menandatangani (di luar aplikasi).', kemampuan: ['Memberi dan meneruskan disposisi', 'Menugaskan pekerjaan', 'Memeriksa dan memaraf surat keluar', 'Melihat seluruh surat dan catatan kegiatan'] },
  sekretaris: { ringkas: 'Menerima surat keluar berparaf untuk ditandatangani kepala instansi.', kemampuan: ['Melihat seluruh surat masuk dan keluar', 'Mengunggah surat keluar yang sudah ditandatangani', 'Menyatakan surat keluar selesai'] },
  pejabat: { ringkas: 'Pejabat/koordinator: menerima disposisi, meneruskan ke seksi, memaraf surat keluar.', kemampuan: ['Menerima, meneruskan, atau mengembalikan disposisi', 'Menugaskan pelaksana di seksinya', 'Memeriksa dan memaraf surat keluar seksinya', 'Membuat surat keluar'] },
  pelaksana: { ringkas: 'Seksi/pelaksana: mengerjakan tugas dan menyusun surat keluar.', kemampuan: ['Mengerjakan tugas dan melaporkan progres', 'Mengunggah surat keluar dan merevisinya', 'Melihat surat yang terkait dengannya'] },
  viewer: { ringkas: 'Hanya melihat surat yang tidak rahasia dan sudah selesai.', kemampuan: ['Melihat surat masuk tidak rahasia', 'Melihat surat keluar yang sudah selesai'] },
};

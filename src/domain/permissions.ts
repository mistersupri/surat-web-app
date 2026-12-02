/**
 * Katalog izin (ceklis "apa yang boleh dilakukan"). Peran hanyalah kumpulan izin yang diberi nama;
 * pengguna dapat memegang beberapa peran dan izinnya digabung. Murni: tidak tahu database maupun HTTP.
 */

export interface PermissionInfo { kode: string; label: string; deskripsi: string; kelompok: string }

export const PERMISSION_LIST = [
  { kode: 'masuk.catat', kelompok: 'Surat masuk', label: 'Mencatat dan mengubah surat masuk', deskripsi: 'Termasuk membaca surat dengan OCR, mengajukannya untuk ditinjau, mengatur kode lacak QR, dan menghapus surat yang belum diproses.' },
  { kode: 'surat.tinjau', kelompok: 'Surat masuk', label: 'Meninjau surat masuk dan memeriksa surat keluar dari seksi', deskripsi: 'Menyetujui atau meminta revisi, serta melihat antrean tinjauan.' },
  { kode: 'masuk.disposisi', kelompok: 'Surat masuk', label: 'Mencatat dan menyerahkan surat disposisi', deskripsi: 'Mengunggah surat disposisi lalu menyerahkannya kepada pejabat atau koordinator.' },
  { kode: 'masuk.putuskan', kelompok: 'Surat masuk', label: 'Memutuskan disposisi dan menugaskan', deskripsi: 'Memberi disposisi (juga untuk banyak surat sekaligus), menugaskan pelaksana pada surat apa pun, dan melihat antrean menunggu disposisi.' },
  { kode: 'masuk.selesaikan', kelompok: 'Surat masuk', label: 'Menyatakan surat masuk selesai', deskripsi: 'Menutup surat masuk setelah seluruh tugasnya tuntas.' },

  { kode: 'unit.kepala', kelompok: 'Disposisi dan tugas', label: 'Mewakili unit kerjanya', deskripsi: 'Menerima disposisi yang ditujukan ke unit, meneruskan atau mengembalikannya, serta melihat surat milik unitnya.' },
  { kode: 'tugas.tugaskan', kelompok: 'Disposisi dan tugas', label: 'Menugaskan pelaksana', deskripsi: 'Memberi tugas kepada pelaksana dari disposisi yang dipegangnya.' },
  { kode: 'tugas.dapat_ditugasi', kelompok: 'Disposisi dan tugas', label: 'Dapat diberi disposisi dan tugas', deskripsi: 'Namanya muncul di daftar penerima disposisi dan penanggung jawab tugas.' },
  { kode: 'kerja.lakukan', kelompok: 'Disposisi dan tugas', label: 'Bekerja pada surat', deskripsi: 'Mengerjakan tugas, ikut berdiskusi, dan mencatat progres. Tanpa izin ini pengguna hanya melihat.' },
  { kode: 'konfirmasi.semua', kelompok: 'Disposisi dan tugas', label: 'Mencatat konfirmasi pada surat mana pun', deskripsi: 'Tanpa izin ini, konfirmasi ke pengirim hanya boleh dicatat pada surat yang tugasnya dipegang sendiri.' },

  { kode: 'keluar.tulis', kelompok: 'Surat keluar', label: 'Membuat dan mengunggah surat keluar', deskripsi: 'Mengunggah surat keluar dari seksi dan merevisinya.' },
  { kode: 'keluar.paraf', kelompok: 'Surat keluar', label: 'Memeriksa dan memaraf surat keluar', deskripsi: 'Memaraf surat keluar atau mengembalikannya untuk direvisi.' },
  { kode: 'keluar.ttd', kelompok: 'Surat keluar', label: 'Mengunggah surat keluar bertanda tangan', deskripsi: 'Mengunggah surat yang sudah ditandatangani kepala instansi dan menyatakannya selesai.' },
  { kode: 'keluar.kelola', kelompok: 'Surat keluar', label: 'Mengelola surat keluar milik siapa pun', deskripsi: 'Mengubah, membatalkan, dan mencatat pengiriman surat keluar yang dibuat orang lain.' },
  { kode: 'keluar.catat_lama', kelompok: 'Surat keluar', label: 'Mencatat surat lama yang sudah ditandatangani', deskripsi: 'Langsung berstatus selesai, nomor surat wajib diisi.' },
  { kode: 'keluar.penandatangan', kelompok: 'Surat keluar', label: 'Dapat menjadi penanda tangan surat', deskripsi: 'Namanya muncul di pilihan penanda tangan.' },

  { kode: 'surat.lihat_semua', kelompok: 'Melihat surat', label: 'Melihat seluruh surat masuk dan keluar', deskripsi: 'Tanpa izin ini pengguna hanya melihat surat yang terkait dengannya.' },
  { kode: 'surat.lihat_terbatas', kelompok: 'Melihat surat', label: 'Melihat surat yang tidak rahasia dan sudah selesai', deskripsi: 'Pemantauan: surat masuk selain yang Rahasia, serta surat keluar yang sudah selesai.' },
  { kode: 'dokumen.buka', kelompok: 'Melihat surat', label: 'Membuka dokumen dan lampiran surat', deskripsi: 'Tanpa izin ini pengguna hanya melihat keterangan surat, bukan berkasnya.' },

  { kode: 'laporan.lihat', kelompok: 'Laporan dan arsip', label: 'Melihat laporan dan statistik', deskripsi: '' },
  { kode: 'audit.lihat', kelompok: 'Laporan dan arsip', label: 'Melihat catatan kegiatan (audit)', deskripsi: '' },
  { kode: 'arsip.kelola', kelompok: 'Laporan dan arsip', label: 'Mengelola arsip', deskripsi: 'Berkas arsip, klasifikasi arsip, dan instansi.' },

  { kode: 'admin', kelompok: 'Sistem', label: 'Mengelola sistem', deskripsi: 'Pengguna, peran, unit kerja, data referensi, pengaturan, cadangan, Google, dan menghapus permanen dari tempat sampah.' },
] as const satisfies readonly PermissionInfo[];

export type Permission = (typeof PERMISSION_LIST)[number]['kode'];
export const PERMISSIONS = PERMISSION_LIST.map((p) => p.kode) as Permission[];
export const PERMISSION_GROUPS = [...new Set(PERMISSION_LIST.map((p) => p.kelompok))];
export const isPermission = (v: unknown): v is Permission => typeof v === 'string' && (PERMISSIONS as string[]).includes(v);

export interface RoleDef { kode: string; nama: string; ringkas: string; izin: Permission[]; terkunci?: boolean }

const BASE: Permission[] = ['dokumen.buka', 'kerja.lakukan', 'konfirmasi.semua'];

/** Peran bawaan. Dibuat sekali saat sistem pertama kali menyala; sesudahnya boleh diubah, kecuali Admin Sistem (selalu semua izin). */
export const DEFAULT_ROLES: RoleDef[] = [
  { kode: 'superadmin', nama: 'Admin Sistem', terkunci: true, ringkas: 'Mengelola seluruh sistem, pengguna, dan data referensi. Selalu memegang semua izin.', izin: PERMISSIONS },
  { kode: 'tu', nama: 'Tata Usaha', ringkas: 'Mencatat surat masuk, mengunggah surat disposisi, dan mengelola arsip.',
    izin: [...BASE, 'masuk.catat', 'masuk.disposisi', 'masuk.selesaikan', 'keluar.tulis', 'keluar.ttd', 'keluar.kelola', 'keluar.catat_lama', 'surat.lihat_semua', 'laporan.lihat', 'arsip.kelola'] },
  { kode: 'penaklik', nama: 'Penaklik', ringkas: 'Meninjau surat masuk dan memeriksa surat keluar dari seksi.',
    izin: [...BASE, 'surat.tinjau', 'masuk.disposisi', 'surat.lihat_semua', 'laporan.lihat', 'arsip.kelola'] },
  { kode: 'pimpinan', nama: 'Pimpinan', ringkas: 'Memutuskan disposisi dan menandatangani (di luar aplikasi).',
    izin: [...BASE, 'masuk.putuskan', 'masuk.disposisi', 'masuk.selesaikan', 'keluar.paraf', 'tugas.tugaskan', 'keluar.penandatangan', 'surat.lihat_semua', 'laporan.lihat', 'audit.lihat'] },
  { kode: 'sekretaris', nama: 'Sekretaris Pimpinan', ringkas: 'Menerima surat keluar berparaf untuk ditandatangani kepala instansi.',
    izin: [...BASE, 'keluar.ttd', 'surat.lihat_semua', 'laporan.lihat'] },
  { kode: 'pejabat', nama: 'Pejabat / Koordinator', ringkas: 'Menerima disposisi, meneruskan ke seksi, memaraf surat keluar.',
    izin: [...BASE, 'unit.kepala', 'tugas.tugaskan', 'tugas.dapat_ditugasi', 'masuk.selesaikan', 'keluar.tulis', 'keluar.paraf', 'keluar.penandatangan', 'laporan.lihat'] },
  { kode: 'pelaksana', nama: 'Pelaksana', ringkas: 'Seksi atau pelaksana: mengerjakan tugas dan menyusun surat keluar.',
    izin: ['dokumen.buka', 'kerja.lakukan', 'tugas.dapat_ditugasi', 'keluar.tulis'] },
  { kode: 'viewer', nama: 'Pemantau', ringkas: 'Hanya melihat surat yang tidak rahasia dan sudah selesai.',
    izin: ['surat.lihat_terbatas', 'laporan.lihat'] },
];

/** Kode peran: huruf kecil, angka, titik, garis bawah, strip. */
export const ROLE_CODE_RE = /^[a-z][a-z0-9._-]{1,31}$/;

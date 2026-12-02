/** Catatan kegiatan (audit): pengelompokan dan kalimat yang mudah dibaca. Murni: tidak tahu database maupun HTTP. */

export interface AuditGroup { kode: string; label: string; /** Awalan atau kode kegiatan (LIKE, % = bebas). */ pola: string[] }

export const AUDIT_GROUPS: AuditGroup[] = [
  { kode: 'akses', label: 'Masuk dan akses berkas', pola: ['LOGIN%', 'LOGOUT', 'UBAH_PASSWORD', 'FILE_DIBUKA'] },
  { kode: 'masuk', label: 'Surat masuk', pola: ['SURAT_MASUK_%', 'SURAT_DIAJUKAN', 'SURAT_PERLU_REVISI', 'SURAT_SELESAI', 'SURAT_DIARSIPKAN', 'SURAT_DIHAPUS%', 'SURAT_DIPULIHKAN', 'PELACAKAN_%', 'KONFIRMASI_%', 'DOKUMEN_DIUNGGAH', 'OCR_SURAT', 'KOMENTAR'] },
  { kode: 'keluar', label: 'Surat keluar', pola: ['SURAT_KELUAR_%'] },
  { kode: 'disposisi', label: 'Disposisi dan tugas', pola: ['DISPOSISI_%', 'TUGAS_%'] },
  { kode: 'pengguna', label: 'Pengguna, peran, dan unit', pola: ['USER_%', 'PERAN_%', 'UNIT_%'] },
  { kode: 'data', label: 'Data induk, template, dan arsip', pola: ['INSTANSI_%', 'KLASIFIKASI_%', 'REFERENSI_%', 'TEMPLATE_%', 'BERKAS_%'] },
  { kode: 'sistem', label: 'Pengaturan, cadangan, dan Google', pola: ['PENGATURAN_%', 'CADANGAN_%', 'GOOGLE_%'] },
];

const LABEL: Record<string, string> = {
  LOGIN: 'Masuk ke aplikasi', LOGIN_GAGAL: 'Gagal masuk (nama pengguna atau kata sandi salah)', LOGOUT: 'Keluar dari aplikasi', UBAH_PASSWORD: 'Mengganti kata sandi', FILE_DIBUKA: 'Membuka berkas',
  SURAT_MASUK_DIBUAT: 'Mencatat surat masuk', SURAT_MASUK_DIUBAH: 'Mengubah data surat masuk', SURAT_DIAJUKAN: 'Mengajukan surat masuk untuk ditinjau', SURAT_PERLU_REVISI: 'Meminta revisi surat masuk',
  SURAT_SELESAI: 'Menyatakan surat masuk selesai', SURAT_DIARSIPKAN: 'Mengarsipkan surat', SURAT_DIHAPUS: 'Memindahkan surat ke Tempat Sampah', SURAT_DIPULIHKAN: 'Memulihkan surat dari Tempat Sampah', SURAT_DIHAPUS_PERMANEN: 'Menghapus surat secara permanen',
  PELACAKAN_DIUBAH: 'Mengubah pengaturan kode lacak', KONFIRMASI_DICATAT: 'Mencatat konfirmasi ke pengirim', DOKUMEN_DIUNGGAH: 'Mengunggah dokumen', OCR_SURAT: 'Membaca surat dengan OCR', KOMENTAR: 'Menulis komentar',
  SURAT_KELUAR_DICATAT: 'Mencatat surat keluar', SURAT_KELUAR_DIUBAH: 'Mengubah surat keluar', SURAT_KELUAR_REVISI_PENAKLIK: 'Penaklik meminta revisi surat keluar', SURAT_KELUAR_REVISI_PEJABAT: 'Pejabat meminta revisi surat keluar',
  SURAT_KELUAR_SELESAI: 'Menyatakan surat keluar selesai (bertanda tangan)', SURAT_KELUAR_DIKIRIM: 'Mencatat pengiriman surat keluar', SURAT_KELUAR_DIBATALKAN: 'Membatalkan surat keluar',
  DISPOSISI_DIBERIKAN: 'Memberi disposisi', DISPOSISI_DITERIMA: 'Menerima disposisi', DISPOSISI_DIKEMBALIKAN: 'Mengembalikan disposisi',
  TUGAS_DIBUAT: 'Membuat tugas', TUGAS_DIPERBARUI: 'Memperbarui kemajuan tugas', TUGAS_DIUBAH: 'Mengubah tugas', TUGAS_TENGGAT_DIUBAH: 'Mengubah batas waktu tugas',
  USER_DIBUAT: 'Menambah pengguna', USER_DIUBAH: 'Mengubah data pengguna', USER_DIHAPUS: 'Menghapus pengguna', USER_DINONAKTIFKAN: 'Menonaktifkan pengguna', USER_DIAKTIFKAN: 'Mengaktifkan pengguna',
  PERAN_DIBUAT: 'Membuat peran', PERAN_DIUBAH: 'Mengubah izin peran', PERAN_DIHAPUS: 'Menghapus peran', PERAN_DITAMBAH: 'Menambahkan peran ke pengguna', PERAN_DICABUT: 'Mencabut peran dari pengguna',
  UNIT_DIBUAT: 'Menambah unit kerja', UNIT_DIUBAH: 'Mengubah unit kerja', UNIT_DIHAPUS: 'Menghapus unit kerja',
  INSTANSI_DIBUAT: 'Menambah instansi', INSTANSI_DIUBAH: 'Mengubah instansi', INSTANSI_DIHAPUS: 'Menghapus instansi', INSTANSI_DINONAKTIFKAN: 'Menonaktifkan instansi',
  KLASIFIKASI_DIBUAT: 'Menambah klasifikasi arsip', KLASIFIKASI_DIUBAH: 'Mengubah klasifikasi arsip', KLASIFIKASI_DIHAPUS: 'Menghapus klasifikasi arsip', KLASIFIKASI_DINONAKTIFKAN: 'Menonaktifkan klasifikasi arsip',
  REFERENSI_DIBUAT: 'Menambah data referensi', REFERENSI_DIUBAH: 'Mengubah data referensi', REFERENSI_DIHAPUS: 'Menghapus data referensi', REFERENSI_DINONAKTIFKAN: 'Menonaktifkan data referensi',
  TEMPLATE_DIBUAT: 'Menambah template', TEMPLATE_DIUBAH: 'Mengubah template', TEMPLATE_DIHAPUS: 'Menghapus template', TEMPLATE_FIELD_DIUBAH: 'Mengubah isian template', TEMPLATE_VERSI_BARU: 'Mengunggah versi template baru', TEMPLATE_VERSI_AKTIF: 'Mengaktifkan versi template',
  BERKAS_DIBUAT: 'Membuat berkas arsip', BERKAS_DIUBAH: 'Mengubah berkas arsip', BERKAS_DITUTUP: 'Menutup berkas arsip', BERKAS_DIHAPUS: 'Menghapus berkas arsip', BERKAS_ISI_DITAMBAH: 'Memasukkan surat ke berkas', BERKAS_ISI_DIKELUARKAN: 'Mengeluarkan surat dari berkas',
  PENGATURAN_DIUBAH: 'Mengubah pengaturan', CADANGAN_DIBUAT: 'Membuat cadangan data', CADANGAN_DIUNDUH: 'Mengunduh cadangan', CADANGAN_DIUNGGAH: 'Mengunggah cadangan', CADANGAN_DIHAPUS: 'Menghapus cadangan', CADANGAN_KE_DRIVE: 'Mengirim cadangan ke Google Drive', CADANGAN_DARI_DRIVE: 'Mengambil cadangan dari Google Drive',
  GOOGLE_TERHUBUNG: 'Menghubungkan akun Google', GOOGLE_DIPUTUS: 'Memutus akun Google', GOOGLE_DIATUR: 'Mengatur Google Drive dan Sheets', GOOGLE_SINKRON: 'Sinkronisasi ke Google',
};

/** Kalimat kegiatan; kegiatan baru yang belum punya kalimat tampil dari kodenya ("User dibuat"). */
export const auditLabel = (aksi: string) => LABEL[aksi] ?? aksi.charAt(0) + aksi.slice(1).toLowerCase().replace(/_/g, ' ');

export const auditGroupOf = (aksi: string) => {
  const hit = AUDIT_GROUPS.find((g) => g.pola.some((p) => (p.endsWith('%') ? aksi.startsWith(p.slice(0, -1)) : aksi === p)));
  return hit ?? null;
};

/** Halaman data yang dicatat, bila ada: surat masuk, surat keluar, tugas, atau template. */
export function auditLink(entitas: string | null, id: string | null): string | null {
  if (!entitas || !id || !/^\d+$/.test(id)) return null;
  if (entitas === 'letter_in') return `/surat-masuk/${id}`;
  if (entitas === 'letter_out') return `/surat-keluar/${id}`;
  if (entitas === 'task') return `/tugas/${id}`;
  if (entitas === 'template') return `/buat-surat/template/${id}`;
  return null;
}

const ENTITAS: Record<string, string> = { letter_in: 'Surat masuk', letter_out: 'Surat keluar', task: 'Tugas', disposition: 'Disposisi', user: 'Pengguna', peran: 'Peran', unit: 'Unit kerja', instansi: 'Instansi', klasifikasi: 'Klasifikasi arsip', referensi: 'Data referensi', template: 'Template', berkas: 'Berkas arsip', setting: 'Pengaturan', cadangan: 'Cadangan', ocr: 'OCR' };
export const auditEntitas = (e: string | null) => (e ? ENTITAS[e] ?? e : '');

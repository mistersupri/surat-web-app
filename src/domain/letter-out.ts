import type { Actor } from './roles';
import { can } from './roles';
import { RICH_MAX, richIsEmpty } from './rich-text';

/**
 * Surat keluar disusun seksi di luar aplikasi, lalu diunggah dan dicatat di arsip surat keluar. Alurnya:
 * seksi unggah draf -> penaklik periksa (revisi atau setuju) -> pejabat periksa dan paraf surat fisik, unggah pindaian
 * (revisi atau setuju) -> surat fisik diserahkan ke sekretaris pimpinan untuk ditandatangani kepala instansi ->
 * pindaian surat bertanda tangan diunggah, status selesai. Pengiriman ke tujuan dicatat setelah itu.
 */
export const STATUS_OUT = {
  DICATAT: 'Dicatat, menunggu pemeriksaan penaklik',
  REVISI_PENAKLIK: 'Perlu revisi (penaklik)',
  PEMERIKSAAN_PEJABAT: 'Menunggu pemeriksaan dan paraf pejabat',
  REVISI_PEJABAT: 'Perlu revisi (pejabat)',
  MENUNGGU_TTD: 'Menunggu tanda tangan kepala instansi',
  SELESAI: 'Selesai, sudah ditandatangani',
  DIKIRIM: 'Sudah dikirim',
  DIBATALKAN: 'Dibatalkan',
} as const;
export type StatusOut = keyof typeof STATUS_OUT;
/** Surat yang sudah sah (ditandatangani): terlihat oleh pemantau dan dihitung sebagai selesai. */
export const OUT_DONE: StatusOut[] = ['SELESAI', 'DIKIRIM'];
export const OUT_REVISI: StatusOut[] = ['REVISI_PENAKLIK', 'REVISI_PEJABAT'];
/** Langkah alur untuk tampilan: urutan, label, dan status yang berarti langkah itu sedang menunggu. */
export const OUT_STEPS = [
  { key: 'seksi', label: 'Draf dari seksi', status: ['REVISI_PENAKLIK', 'REVISI_PEJABAT'] as StatusOut[] },
  { key: 'penaklik', label: 'Diperiksa penaklik', status: ['DICATAT'] as StatusOut[] },
  { key: 'pejabat', label: 'Diperiksa dan diparaf pejabat', status: ['PEMERIKSAAN_PEJABAT'] as StatusOut[] },
  { key: 'ttd', label: 'Ditandatangani kepala instansi', status: ['MENUNGGU_TTD'] as StatusOut[] },
  { key: 'selesai', label: 'Selesai', status: ['SELESAI', 'DIKIRIM'] as StatusOut[] },
];

export const METODE_KIRIM = ['Surat resmi', 'Email', 'WhatsApp', 'Tatap muka', 'Sistem/aplikasi', 'Lainnya'] as const;
/** Tanda tempat nomor pada surat yang dibuat dari template sebelum nomornya diketahui. */
export const PLACEHOLDER_NOMOR = '[nomor surat]';

/**
 * Placeholder yang diisi dari kolom bawaan formulir Buat Surat, bukan dari daftar isian template. Nama lain yang lazim
 * di template kantor ikut dikenali, sehingga template seperti {{tujuan_surat}}, {{tanggal_surat}}, dan
 * {{nomor_klasifikasi}} langsung terisi tanpa diatur ulang.
 */
export const BAWAAN_ALIAS = {
  perihal: 'perihal', hal: 'perihal',
  nama_penerima: 'kepada', kepada: 'kepada', tujuan: 'kepada', tujuan_surat: 'kepada', yth: 'kepada',
  instansi_tujuan: 'instansi', nama_instansi_tujuan: 'instansi',
  unit_tujuan: 'unit', unit_kerja_tujuan: 'unit',
  tempat_tujuan: 'tempat', alamat_tujuan: 'tempat', di: 'tempat',
  tanggal: 'tanggal', tanggal_surat: 'tanggal', tgl_surat: 'tanggal',
  sifat: 'sifat', sifat_surat: 'sifat',
  lampiran: 'lampiran', jumlah_lampiran: 'lampiran',
  nomor_klasifikasi: 'kode', kode_klasifikasi: 'kode', klasifikasi: 'kode',
  nomor_urut: 'urut',
} as const;
export type BawaanKey = (typeof BAWAAN_ALIAS)[keyof typeof BAWAAN_ALIAS];
export const BAWAAN = new Set<string>(Object.keys(BAWAAN_ALIAS));
/** Placeholder yang diisi sistem: nomor lengkap, identitas kantor, dan penanda tangan (dengan nama lain yang lazim). */
export const SISTEM_FIELDS = new Set([
  'nomor_surat', 'nomor', 'kop_instansi', 'kop_alamat', 'kota',
  'penandatangan', 'penandatangan_nama', 'penandatangan_jabatan', 'penandatangan_nip', 'penandatangan_pangkat',
  'nama_penandatangan', 'jabatan_penandatangan', 'nip_penandatangan', 'pangkat_penandatangan',
]);
/**
 * Isian template yang memuat data pejabat penanda tangan, mis. "Nama Kepala Sudin" atau "NIP Kepala Sudin". Dikenali dari nama atau
 * labelnya (ada kata kepala, pimpinan, pejabat, atau penanda tangan, dan kata nama, NIP, jabatan, atau pangkat). Isiannya diambil
 * dari akun penanda tangan yang dipilih; bila data akunnya kosong, pengguna mengisinya sendiri.
 */
export type SignerFieldKind = 'nama' | 'nip' | 'jabatan' | 'pangkat';
export function signerFieldKind(f: Pick<TemplateField, 'name' | 'label'>): SignerFieldKind | null {
  const t = `${f.name} ${f.label}`.toLowerCase().replace(/[_-]+/g, ' ');
  if (!/\b(kepala|pimpinan|pejabat|penandatangan|penanda tangan)\b/.test(t)) return null;
  if (/\bnip\b/.test(t)) return 'nip';
  if (/\b(pangkat|golongan)\b/.test(t)) return 'pangkat';
  if (/\bjabatan\b/.test(t)) return 'jabatan';
  if (/\bnama\b/.test(t)) return 'nama';
  return null;
}

/** Kolom tabel berulang (mis. daftar siswa): `auto` untuk kolom nomor urut yang diisi otomatis. */
export interface TableColumn { name: string; label: string; auto?: boolean }
export interface TemplateField {
  name: string; label: string; type: 'text' | 'textarea' | 'rich' | 'date' | 'table'; required: boolean; sistem?: boolean; bawaan?: boolean;
  /** Hanya untuk type "table": kolom baris yang diulang. */
  columns?: TableColumn[];
}
/** Isian yang diisi formulir bawaan atau sistem (tidak tampil sebagai isian template). Ditentukan dari nama agar berlaku juga untuk template lama. */
export const isAutoField = (f: Pick<TemplateField, 'name' | 'type' | 'sistem'>) => f.type !== 'table' && (BAWAAN.has(f.name) || SISTEM_FIELDS.has(f.name) || Boolean(f.sistem));
export const withBawaan = (fields: TemplateField[]) => fields.map((f) => ({ ...f, bawaan: f.type !== 'table' && BAWAAN.has(f.name), sistem: f.type !== 'table' && (SISTEM_FIELDS.has(f.name) || Boolean(f.sistem)) }));

/** Baris tabel isian dari nilai tersimpan (JSON). Nilai rusak dianggap kosong. */
export function tableRows(raw: string | null | undefined): Record<string, string>[] {
  if (!raw) return [];
  try {
    const v = JSON.parse(raw);
    return Array.isArray(v) ? v.filter((x) => x && typeof x === 'object').map((x) => Object.fromEntries(Object.entries(x).map(([k, y]) => [k, String(y ?? '')]))) : [];
  } catch { return []; }
}
const tableEmpty = (raw: string | undefined) => tableRows(raw).every((r) => Object.values(r).every((v) => !v.trim()));

export interface LetterOut {
  id: number;
  no_agenda: string;
  letter_in_id: number | null;
  /** Hanya surat lama yang dulu dibuat langsung dari template. */
  template_version_id: number | null;
  jenis: string;
  sifat: string;
  perihal: string;
  tujuan: string;
  /** Instansi dan unit kerja tujuan (unit kerja adalah bagian dari instansi). */
  instansi: string | null;
  unit_kerja: string | null;
  /** Kode klasifikasi arsip (Kepgub), bagian dari nomor surat. */
  kode_klasifikasi: string | null;
  lampiran: string | null;
  catatan: string | null;
  fields: Record<string, string>;
  status: StatusOut;
  nomor_surat: string | null;
  tgl_surat: string;
  penandatangan_id: number | null;
  created_by: number;
  sent_at: string | null;
  sent_method: string | null;
  batal_alasan: string | null;
}

const owner = (user: Actor, lo: Pick<LetterOut, 'created_by'>) => lo.created_by === user.id || can.manageOut(user);

/** Data surat dapat diubah saat revisi (oleh pembuat), dan saat menunggu tanda tangan (nomor dan tanggal, oleh sekretaris atau TU). */
export const canEditOut = (user: Actor, lo: Pick<LetterOut, 'status' | 'created_by'>) =>
  (OUT_REVISI.includes(lo.status) && owner(user, lo)) || (lo.status === 'MENUNGGU_TTD' && can.ttd(user));

export function letterOutAbilities(user: Actor, lo: Pick<LetterOut, 'status' | 'created_by'>) {
  const mine = owner(user, lo);
  const live = !['DIBATALKAN'].includes(lo.status);
  const final = OUT_DONE.includes(lo.status);
  return {
    edit: canEditOut(user, lo),
    /** Pembuat mengajukan ulang setelah merevisi. */
    ajukan: OUT_REVISI.includes(lo.status) && mine,
    periksa: lo.status === 'DICATAT' && can.tinjau(user),
    paraf: lo.status === 'PEMERIKSAAN_PEJABAT' && can.paraf(user),
    ttd: lo.status === 'MENUNGGU_TTD' && can.ttd(user),
    kirim: lo.status === 'SELESAI' && mine,
    batal: live && !final && mine,
    hapus: can.admin(user) || (mine && ['DICATAT', 'DIBATALKAN'].includes(lo.status)),
    komentar: can.work(user),
    unggah: can.work(user) && live && (mine || can.writeOut(user) || can.paraf(user) || can.ttd(user)),
    /** Jenis dokumen yang boleh diunggah pengguna ini pada status ini. */
    kategori: [
      ...((!final && (mine || can.writeOut(user))) ? ['DRAF', 'PENDUKUNG'] : []),
      ...(lo.status === 'PEMERIKSAAN_PEJABAT' && can.paraf(user) ? ['PARAF'] : []),
      ...(lo.status === 'MENUNGGU_TTD' && can.ttd(user) ? ['TTD'] : []),
    ] as ('DRAF' | 'PARAF' | 'TTD' | 'PENDUKUNG')[],
  };
}
export type LetterOutAbilities = ReturnType<typeof letterOutAbilities>;

export const isOwnerOut = owner;

/** Ambil nilai field dari masukan, hanya untuk field isian (bukan sistem, bukan bawaan). */
export function cleanFields(fields: TemplateField[], input: Record<string, unknown> | null | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const f of fields) {
    if (isAutoField(f)) continue;
    const v = input?.[f.name];
    if (f.type === 'table') {
      // Paling banyak 500 baris, setiap sel 2000 huruf; hanya kolom yang dikenal template.
      const cols = (f.columns || []).map((c) => c.name);
      const rows = tableRows(typeof v === 'string' ? v : JSON.stringify(v ?? [])).slice(0, 500)
        .map((r) => Object.fromEntries(cols.map((c) => [c, (r[c] || '').slice(0, 2000)])));
      out[f.name] = JSON.stringify(rows);
      continue;
    }
    out[f.name] = v == null ? '' : String(v).slice(0, f.type === 'rich' ? RICH_MAX : 4000);
  }
  return out;
}
export const missingRequired = (fields: TemplateField[], values: Record<string, string>) =>
  fields.filter((f) => f.required && !isAutoField(f) && (f.type === 'table' ? tableEmpty(values[f.name]) : richIsEmpty(values[f.name]))).map((f) => f.label);


export const ROMAWI = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];

export interface NumberingConfig { format: string; kode_default: string; digits: number }
export const DEFAULT_NUMBERING: NumberingConfig = { format: '{klasifikasi}/{urut}/{unit}/{bulan_romawi}/{tahun}', kode_default: '000', digits: 3 };

/** Bagian yang dapat dipakai dalam pola nomor surat. `{kode}` adalah nama lama {klasifikasi} dan tetap dikenali. */
export const NOMOR_TOKENS = [
  { token: '{urut}', desc: 'Nomor urut surat keluar per tahun (wajib)', contoh: '007' },
  { token: '{klasifikasi}', desc: 'Kode klasifikasi arsip surat, mis. PK.00.00', contoh: 'PK.00.00' },
  { token: '{unit}', desc: 'Kode kantor dari Identitas kantor', contoh: 'Sudin-JP2' },
  { token: '{bulan_romawi}', desc: 'Bulan tanggal surat dalam angka Romawi', contoh: 'X' },
  { token: '{bulan}', desc: 'Bulan tanggal surat, dua angka', contoh: '10' },
  { token: '{tahun}', desc: 'Tahun tanggal surat', contoh: '2026' },
] as const;
const TOKEN_NAMES = new Set<string>([...NOMOR_TOKENS.map((t) => t.token), '{kode}']);

/** Periksa pola nomor: bagian tak dikenal dan {urut} yang hilang adalah galat; tanpa klasifikasi hanya peringatan. */
export function checkPolaNomor(format: string): { error: string | null; warning: string | null; format: string } {
  const normalized = format.replaceAll('{kode}', '{klasifikasi}');
  const unknown = [...new Set((normalized.match(/\{[^{}]*\}/g) || []).filter((t) => !TOKEN_NAMES.has(t)))];
  const error = unknown.length ? `Bagian ${unknown.join(', ')} tidak dikenal. Pakai: ${NOMOR_TOKENS.map((t) => t.token).join(', ')}`
    : !normalized.includes('{urut}') ? 'Pola nomor harus memuat {urut}' : null;
  const warning = error || normalized.includes('{klasifikasi}') ? null : 'Pola belum memuat {klasifikasi}, sehingga nomor surat tidak menyertakan kode klasifikasi arsip.';
  return { error, warning, format: normalized };
}

/** Susun nomor surat dari pola. Urutan (urut) diberikan oleh penyedia urutan atomik. */
export function formatNomor(cfg: NumberingConfig, p: { kode: string | null; urut: number; unit: string; tglSurat: string; urutText?: string }) {
  const year = p.tglSurat.slice(0, 4);
  const month = Number(p.tglSurat.slice(5, 7));
  const klasifikasi = p.kode || cfg.kode_default;
  return cfg.format
    .replaceAll('{klasifikasi}', klasifikasi)
    .replaceAll('{kode}', klasifikasi)
    .replaceAll('{urut}', p.urutText ?? String(p.urut).padStart(cfg.digits, '0'))
    .replaceAll('{unit}', p.unit || '')
    .replaceAll('{bulan_romawi}', ROMAWI[month - 1])
    .replaceAll('{bulan}', String(month).padStart(2, '0'))
    .replaceAll('{tahun}', year);
}

export const outAgenda = (year: string, seq: number) => `SK-${year}-${String(seq).padStart(6, '0')}`;

/** Pengganti nomor urut yang belum ada. */
export const NOMOR_KOSONG = '……';
/**
 * Nomor surat dari pola kantor untuk surat yang dibuat dari template. `urut` boleh teks (mis. e-0779) dan boleh
 * kosong (diganti titik-titik agar diisi tangan setelah dicetak).
 */
export function nomorDraft(cfg: NumberingConfig, p: { urut: string; kode: string | null; unit: string; tglSurat: string }) {
  const urut = p.urut.trim();
  const mark = '\u0000URUT\u0000';
  return formatNomor({ ...cfg, digits: 0 }, { kode: p.kode, urut: 0, unit: p.unit, tglSurat: p.tglSurat, urutText: mark })
    .replace(mark, /^\d+$/.test(urut) ? urut.padStart(cfg.digits, '0') : urut || NOMOR_KOSONG);
}

/**
 * Port: kontrak yang dibutuhkan use case dari dunia luar (database, file, OCR, dokumen).
 * Implementasinya ada di src/server/infrastructure dan dirangkai di src/server/container.ts.
 * Arah ketergantungan: infrastructure -> application -> domain, tidak pernah sebaliknya.
 */
import type { Instansi, InstansiOption, Klasifikasi, RefItem, RefKategori } from '@/domain/reference';
import type { Actor, RoleRef, Permission } from '@/domain/roles';
import type { Disposition, KategoriDokumen, LetterIn, StageCounts, StatusIn } from '@/domain/letter-in';
import type { LetterOut, StatusOut, TemplateField } from '@/domain/letter-out';
import type { ChecklistItem, Task, TaskStatus } from '@/domain/task';
import type { TrackingFacts } from '@/domain/tracking';

export type Row = Record<string, unknown> & { id: number };
export interface Page<T = Row> { items: T[]; total: number; page: number; pageSize: number }
export interface IdList { ids: number[]; total: number; terpotong: boolean }
/** Parameter kueri mentah untuk halaman dan urutan (page, pageSize, sort, dir). */
export type PageQuery = Record<string, string | undefined>;
export interface Visible { id: number; permissions: readonly Permission[]; unit_id: number | null }

/** File yang diterima dari formulir unggah. */
export interface IncomingFile { name: string; type: string; buffer: Buffer }

/* ======================= Unit of work ======================= */

export interface UnitOfWork {
  /** Jalankan fn dalam satu transaksi; semua repos di dalamnya memakai koneksi yang sama. */
  run<T>(fn: (r: Repos) => Promise<T>): Promise<T>;
  /** Repos tanpa transaksi, untuk bacaan. */
  read: Repos;
}

export interface Repos {
  users: UsersRepo;
  roles: RolesRepo;
  sessions: SessionsRepo;
  units: UnitsRepo;
  settings: SettingsRepo;
  journal: JournalRepo;
  lettersIn: LettersInRepo;
  dispositions: DispositionsRepo;
  tasks: TasksRepo;
  confirmations: ConfirmationsRepo;
  attachments: AttachmentsRepo;
  lettersOut: LettersOutRepo;
  templates: TemplatesRepo;
  refs: RefsRepo;
  instansi: InstansiRepo;
  klasifikasi: KlasifikasiRepo;
  trash: TrashRepo;
  berkas: BerkasRepo;
  lettersInQueries: ListQueries<LetterInFilter, LetterInListRow>;
  dispositionQueries: Omit<ListQueries<DispositionFilter>, 'exportRows'>;
  taskQueries: ListQueries<TaskFilter, TaskListRow>;
  letterOutQueries: ListQueries<LetterOutFilter, LetterOutListRow>;
  insightQueries: InsightQueries;
  reportQueries: ReportQueries;
}

/* ======================= Repositori tulis ======================= */

export interface RefsRepo {
  list(kategori: RefKategori, onlyActive: boolean): Promise<RefItem[]>;
  count(kategori: RefKategori): Promise<number>;
  find(id: number): Promise<RefItem | null>;
  exists(kategori: RefKategori, nilai: string, exceptId?: number): Promise<boolean>;
  /** Nilai aktif yang sama (tanpa membedakan huruf besar), dengan ejaan resmi dari tabel. */
  canonical(kategori: RefKategori, nilai: string): Promise<string | null>;
  insert(v: { kategori: RefKategori; nilai: string; keterangan: string | null; urutan: number }): Promise<number>;
  update(id: number, v: { nilai: string; keterangan: string | null; urutan: number; aktif: boolean }): Promise<boolean>;
  setActive(id: number, aktif: boolean): Promise<boolean>;
  /** Jumlah data yang memakai nilai ini (surat, disposisi, konfirmasi). */
  usage(kategori: RefKategori, nilai: string): Promise<number>;
  remove(id: number): Promise<boolean>;
}

export type InstansiInput = Pick<Instansi, 'nama' | 'singkatan' | 'alamat' | 'telepon' | 'email'>;
export interface KlasifikasiFilter { q?: string; aktif: boolean | null }
export interface KlasifikasiRepo {
  list(f: KlasifikasiFilter, q: Record<string, string | undefined>): Promise<{ items: Klasifikasi[]; total: number; page: number; pageSize: number }>;
  all(f: KlasifikasiFilter): Promise<Klasifikasi[]>;
  options(): Promise<Pick<Klasifikasi, 'kode' | 'nama'>[]>;
  find(id: number): Promise<Klasifikasi | null>;
  remove(id: number): Promise<boolean>;
  idByKode(kode: string): Promise<number | null>;
  /** Kode resmi (ejaan di tabel) bila kode aktif dikenal. */
  canonical(kode: string): Promise<string | null>;
  insert(v: Pick<Klasifikasi, 'kode' | 'nama' | 'keterangan'>): Promise<number>;
  update(id: number, v: Pick<Klasifikasi, 'kode' | 'nama' | 'keterangan' | 'aktif'>): Promise<boolean>;
  setActive(id: number, aktif: boolean): Promise<boolean>;
}

export interface InstansiFilter { q?: string; aktif: boolean | null }
export interface InstansiRepo {
  list(f: InstansiFilter, q: Record<string, string | undefined>): Promise<{ items: Instansi[]; total: number; page: number; pageSize: number }>;
  all(f: InstansiFilter): Promise<Instansi[]>;
  options(): Promise<InstansiOption[]>;
  find(id: number): Promise<Instansi | null>;
  idByName(nama: string): Promise<number | null>;
  insert(v: InstansiInput): Promise<number>;
  update(id: number, v: InstansiInput & { aktif: boolean }): Promise<boolean>;
  /** Instansi kantor sendiri; dibuat dari nama kantor di Pengaturan bila belum ada. */
  ensureOwn(nama: string, alamat: string | null): Promise<number>;
  setActive(id: number, aktif: boolean): Promise<boolean>;
  remove(id: number): Promise<boolean>;
}

export interface LoginUser extends Actor { aktif: boolean; password_hash: string }
export interface NewUser { username: string; nama: string; nip: string | null; pangkat: string | null; jabatan: string | null; email: string | null; role_ids: number[]; unit_id: number | null; password_hash: string }
export interface UserChanges { nama: string; nip: string | null; pangkat: string | null; jabatan: string | null; email: string | null; unit_id: number | null; aktif: boolean }
export interface UserFilter { roles: string[]; unit: number | null; aktif: boolean | null; q?: string }

export interface RoleRecord { id: number; kode: string; nama: string; ringkas: string; izin: Permission[]; terkunci: boolean; anggota: number }
export interface RolesRepo {
  list(): Promise<RoleRecord[]>;
  byId(id: number): Promise<RoleRecord | null>;
  byIds(ids: number[]): Promise<RoleRecord[]>;
  idByKode(kode: string): Promise<number | null>;
  kodeExists(kode: string): Promise<boolean>;
  namaExists(nama: string, exceptId?: number): Promise<boolean>;
  insert(r: { kode: string; nama: string; ringkas: string; izin: Permission[] }): Promise<number>;
  update(id: number, r: { nama: string; ringkas: string; izin: Permission[] }): Promise<void>;
  remove(id: number): Promise<void>;
  /** Jumlah pengguna (aktif atau tidak) yang memegang peran. */
  usage(id: number): Promise<number>;
  /** Anggota aktif suatu peran (untuk halaman Peran). */
  members(id: number): Promise<{ id: number; username: string; nama: string; jabatan: string | null; unit_nama: string | null }[]>;
  /** Tambah atau cabut satu peran dari banyak pengguna sekaligus. */
  grant(roleId: number, userId: number): Promise<void>;
  revoke(roleId: number, userId: number): Promise<void>;
}

export interface AuditFilter { limit: number; offset: number; aksi: string | null; pola: string[]; user: number | null; q: string | null; from: string | null; to: string | null }

export interface UsersRepo {
  findForLogin(username: string): Promise<LoginUser | null>;
  passwordHash(id: number): Promise<string | null>;
  setPasswordHash(id: number, hash: string): Promise<void>;
  name(id: number): Promise<string | null>;
  unitId(id: number): Promise<number | null>;
  signer(id: number): Promise<{ nama: string; jabatan: string | null; nip: string | null; pangkat: string | null } | null>;
  isActive(id: number): Promise<boolean>;
  isSigner(id: number): Promise<boolean>;
  /** Pengguna aktif yang memegang salah satu izin (lewat peran apa pun). */
  activeIdsByPermission(izin: Permission[]): Promise<number[]>;
  /** Pemegang izin unit.kepala aktif dalam unit; bila tidak ada, semua anggota aktif unit. */
  unitRecipients(unitId: number): Promise<number[]>;
  byUsernames(names: string[]): Promise<Visible[]>;
  options(): Promise<Row[]>;
  list(f: UserFilter, page: PageQuery): Promise<Page>;
  ids(f: UserFilter): Promise<IdList>;
  usernameExists(username: string): Promise<boolean>;
  insert(u: NewUser): Promise<number>;
  update(id: number, u: UserChanges): Promise<boolean>;
  setActive(id: number, aktif: boolean): Promise<boolean>;
  /** Ganti seluruh peran seorang pengguna. */
  setRoles(id: number, roleIds: number[]): Promise<void>;
  /** Peran seorang pengguna. */
  rolesOf(id: number): Promise<RoleRef[]>;
  /** Jumlah akun aktif yang memegang izin tertentu, dengan atau tanpa akun tertentu. */
  countActiveWithPermission(izin: Permission, except?: number): Promise<number>;
  /** Hapus akun yang belum punya riwayat; 'dipakai' bila sudah tercatat di surat, disposisi, tugas, atau audit. */
  remove(id: number): Promise<'ok' | 'dipakai' | 'tidak_ada'>;
  count(): Promise<number>;
  idByUsername(username: string): Promise<number | null>;
}

export interface SessionsRepo {
  create(tokenHash: string, userId: number, hours: number): Promise<void>;
  findActor(tokenHash: string): Promise<Actor | null>;
  delete(tokenHash: string): Promise<void>;
  deleteOthers(userId: number, keepTokenHash: string): Promise<void>;
  deleteForUser(userId: number): Promise<void>;
  deleteExpired(): Promise<void>;
}

export interface UnitsRepo {
  list(instansiId?: number | null): Promise<Row[]>;
  /** Aktif dan milik kantor sendiri (boleh dipakai untuk pengguna dan disposisi). */
  isActive(id: number): Promise<boolean>;
  /** Unit milik kantor sendiri (aktif atau tidak). */
  isInternal(id: number): Promise<boolean>;
  name(id: number): Promise<string>;
  codeExists(kode: string): Promise<boolean>;
  insert(nama: string, kode: string, instansiId: number | null): Promise<number>;
  update(id: number, nama: string, aktif: boolean, instansiId: number | null): Promise<boolean>;
  ensure(kode: string, nama: string): Promise<void>;
  idByCode(kode: string): Promise<number | null>;
  idByName(instansiId: number, nama: string): Promise<number | null>;
  /** Pasangkan unit yang belum punya instansi ke instansi kantor sendiri. */
  adoptOrphans(instansiId: number): Promise<void>;
  remove(id: number): Promise<'ok' | 'dipakai' | 'tidak_ada'>;
  /** Jumlah pengguna dan surat yang memakai unit ini (surat menyimpan nama unit sebagai teks). */
  usage(id: number): Promise<{ pengguna: number; nonaktif: number; surat: number }>;
  /** Lepaskan pengguna nonaktif dari unit (unit_id dikosongkan) agar unit dapat dihapus. */
  detachInactiveUsers(id: number): Promise<void>;
}

export interface SettingsRepo {
  get<T>(key: string): Promise<T | null>;
  set(key: string, value: unknown): Promise<void>;
  ensure(key: string, value: unknown): Promise<void>;
  all(): Promise<Record<string, unknown>>;
}

export interface AuditEntry { userId: number | null; ip: string | null; aksi: string; entitas: string; entitasId: number | string | null; detail: Record<string, unknown> }
export interface EventEntry { letterInId?: number | null; letterOutId?: number | null; userId: number | null; tipe: string; teks: string; meta?: Record<string, unknown> }
export interface Notice { tipe: string; judul: string; isi?: string | null; link?: string | null; dedupe?: string | null }

export interface JournalRepo {
  audit(e: AuditEntry): Promise<void>;
  /** Riwayat (timeline). Tidak ada jalur ubah atau hapus. */
  event(e: EventEntry): Promise<void>;
  notify(userIds: number[], n: Notice, exceptUserId?: number | null): Promise<void>;
  /** Nomor urut atomik per kunci, aman untuk permintaan bersamaan. */
  nextSeq(key: string): Promise<number>;
  auditPage(f: AuditFilter): Promise<{ items: Row[]; total: number }>;
  notifications(userId: number, f: { page: number; pageSize: number; unreadOnly: boolean }): Promise<Page & { unread: number }>;
  markRead(userId: number, ids: number[] | 'all'): Promise<void>;
}

export interface NewLetterIn {
  no_agenda: string; case_no: string; no_surat: string; tgl_surat: string; tgl_diterima: string; asal: string; instansi: string | null;
  unit_kerja: string | null; kode_klasifikasi: string | null; alamat: string | null; perihal: string; jenis: string; sifat: string; prioritas: string; lampiran: string | null; catatan: string | null;
  sla_due: string; qr_token: string; created_by: number; track_code: string; track_enabled: boolean;
}
export interface LetterInMeta {
  no_surat: string; tgl_surat: string; asal: string; instansi: string | null; unit_kerja: string | null; kode_klasifikasi: string | null;
  alamat: string | null; perihal: string; jenis: string; sifat: string; prioritas: string; lampiran: string | null; catatan: string | null; sla_due: string;
}

export interface LettersInRepo {
  findVisible(actor: Actor, id: number): Promise<LetterIn | null>;
  exists(id: number): Promise<boolean>;
  isVisibleTo(user: Visible, id: number): Promise<boolean>;
  insert(l: NewLetterIn): Promise<{ id: number; no_agenda: string; case_no: string }>;
  updateMeta(id: number, m: LetterInMeta): Promise<void>;
  lockStatus(id: number): Promise<StatusIn | null>;
  setStatus(id: number, status: StatusIn): Promise<void>;
  statusFacts(id: number): Promise<{ dispositions: { status: string; accepted_at: string | null }[]; tasks: { status: string }[]; outs: { status: string }[] }>;
  stageCounts(id: number): Promise<StageCounts>;
  completionFacts(id: number): Promise<{ tasks: { status: string }[]; outs: { no_agenda: string; status: string }[]; confirmations: number }>;
  markForwarded(id: number): Promise<void>;
  /** Catat waktu diteruskan bila belum, dan ubah status awal menjadi DIDISPOSISIKAN. */
  markDisposed(id: number, currentStatus: StatusIn): Promise<void>;
  finish(id: number): Promise<void>;
  archive(id: number): Promise<void>;
  setTracking(id: number, code: string, enabled: boolean): Promise<void>;
  participants(id: number): Promise<number[]>;
  timeline(id: number): Promise<Row[]>;
  summary(id: number): Promise<Row | null>;
  /** Kode lacak surat dari token QR lembar disposisi (untuk pengunjung tanpa login). */
  trackByQrToken(token: string): Promise<{ id: number; track_code: string; track_enabled: boolean; selesai_at: string | null } | null>;
  trackingFacts(code: string): Promise<(TrackingFacts & { track_enabled: boolean }) | null>;
}

export interface DispositionRow extends Disposition { dari_nama: string; ke_nama: string | null; ke_unit: string | null; [k: string]: unknown }
export interface NewDisposition { letterInId: number; parentId: number | null; fromUserId: number; toUserId: number | null; toUnitId: number | null; tindakan: string[]; instruksi: string; deadline: string; prioritas: string }

export interface DispositionsRepo {
  forLetter(letterId: number): Promise<DispositionRow[]>;
  rawForLetter(letterId: number): Promise<Disposition[]>;
  lock(id: number): Promise<Disposition | null>;
  lockInLetter(id: number, letterId: number): Promise<Disposition | null>;
  insert(d: NewDisposition): Promise<number>;
  accept(id: number, userId: number): Promise<void>;
  acceptHeldBy(letterId: number, userId: number): Promise<void>;
  giveBack(id: number, alasan: string): Promise<void>;
  revive(id: number): Promise<void>;
  markForwarded(id: number): Promise<void>;
  finishForLetter(letterId: number): Promise<void>;
  openTaskCount(id: number): Promise<number>;
  sheetRows(letterId: number): Promise<Row[]>;
}

export interface TaskRow extends Task { pic_nama: string; assigner_nama: string; no_agenda: string; perihal: string; [k: string]: unknown }
export interface NewTask { letterInId: number; dispositionId: number | null; judul: string; deskripsi: string | null; picUserId: number; assignerId: number; startDate: string; deadline: string; prioritas: string; checklist: ChecklistItem[] }

export interface TasksRepo {
  find(id: number): Promise<TaskRow | null>;
  forLetter(letterId: number): Promise<TaskRow[]>;
  updates(id: number): Promise<Row[]>;
  insert(t: NewTask): Promise<number>;
  update(id: number, t: { judul: string; deskripsi: string | null; deadline: string; prioritas: string; picUserId: number }): Promise<void>;
  setProgress(id: number, status: TaskStatus, progress: number, checklist: ChecklistItem[] | null): Promise<void>;
  addUpdate(u: { taskId: number; userId: number; progress: number; status: TaskStatus; catatan: string | null }): Promise<void>;
  setDeadline(id: number, deadline: string): Promise<void>;
  hasPic(letterId: number, userId: number): Promise<boolean>;
  dueSoon(): Promise<{ id: number; judul: string; deadline: string; pic_user_id: number; assigner_id: number; no_agenda: string }[]>;
}

export interface ConfirmationsRepo {
  forLetter(letterId: number): Promise<Row[]>;
  insert(c: { letterInId: number; tanggal: string; metode: string; pihak: string; hasil: string; catatan: string | null; buktiAttachmentId: number | null; userId: number }): Promise<number>;
}

export interface AttachmentRecord { id: number; nama: string; kategori: string; versi: number; ukuran: number; mime: string; created_at: string }
export interface AttachmentsRepo {
  find(id: number): Promise<{ id: number; nama: string; mime: string; path: string; letter_in_id: number | null; letter_out_id: number | null } | null>;
  lastVersion(groupKey: string, letterInId: number | null, letterOutId: number | null): Promise<number>;
  /** Jumlah dokumen suatu kategori pada surat masuk atau keluar. */
  countKategori(arah: Arah, letterId: number, kategori: KategoriDokumen): Promise<number>;
  insert(a: { letterInId: number | null; letterOutId: number | null; taskId: number | null; kategori: KategoriDokumen; nama: string; mime: string; ukuran: number; path: string; versi: number; groupKey: string; uploaderId: number }): Promise<AttachmentRecord>;
  forLetterIn(letterId: number): Promise<Row[]>;
  forLetterOut(letterId: number): Promise<Row[]>;
  forTask(taskId: number): Promise<Row[]>;
  /** Lampiran yang belum diunggah ke Google Drive, dengan surat pemiliknya untuk menyusun folder. */
  pendingDrive(limit: number): Promise<DrivePending[]>;
  setDrive(id: number, driveFileId: string): Promise<void>;
  driveCounts(): Promise<{ total: number; tersinkron: number }>;
  /** Lupakan status unggahan (folder Drive diganti): semua file diunggah lagi ke folder baru. */
  resetDrive(): Promise<void>;
}
export interface DrivePending { id: number; nama: string; mime: string; path: string; versi: number; arah: 'masuk' | 'keluar'; no_agenda: string; perihal: string; tanggal: string }

export type LetterOutRecord = Pick<LetterOut, 'jenis' | 'sifat' | 'perihal' | 'tujuan' | 'instansi' | 'unit_kerja' | 'kode_klasifikasi' | 'lampiran' | 'catatan' | 'nomor_surat' | 'tgl_surat' | 'penandatangan_id'>
export type NewLetterOut = LetterOutRecord & { no_agenda: string; letterInId: number | null; createdBy: number }

export interface LettersOutRepo {
  findVisible(actor: Actor, id: number): Promise<LetterOut | null>;
  exists(id: number): Promise<boolean>;
  isVisibleTo(user: Visible, id: number): Promise<boolean>;
  lock(id: number): Promise<LetterOut | null>;
  insert(l: NewLetterOut): Promise<LetterOut>;
  updateRecord(id: number, l: LetterOutRecord): Promise<void>;
  /** Surat lain (bukan `exceptId`) yang sudah memakai nomor ini. */
  byNomor(nomor: string, exceptId?: number): Promise<{ id: number; no_agenda: string } | null>;
  setNomor(id: number, nomor: string): Promise<void>;
  markSent(id: number, metode: string, tanggal: string): Promise<void>;
  setStatus(id: number, status: StatusOut): Promise<void>;
  /** Catat langkah persetujuan (aksi: PENAKLIK_SETUJU, PENAKLIK_REVISI, PARAF, PEJABAT_REVISI, SELESAI). */
  addApproval(id: number, userId: number, aksi: string, catatan: string | null): Promise<void>;
  cancel(id: number, alasan: string): Promise<void>;
  /** Jumlah hasil pindai surat bertanda tangan (kategori TTD). */
  signedCount(id: number): Promise<number>;
  approvals(id: number): Promise<Row[]>;
  forLetterIn(letterInId: number): Promise<Row[]>;
  timeline(id: number): Promise<Row[]>;
}

export interface TemplateVersion { id: number; template_id: number; versi: number; file_path: string; fields: TemplateField[]; aktif: boolean }
export interface TemplatesRepo {
  list(onlyActive: boolean): Promise<(Row & { versi_aktif_id: number | null })[]>;
  find(id: number): Promise<(Row & { aktif: boolean }) | null>;
  versions(id: number, onlyActive: boolean): Promise<(Row & { fields: TemplateField[] })[]>;
  version(id: number): Promise<TemplateVersion | null>;
  versionWithTemplate(id: number): Promise<(TemplateVersion & { jenis: string; template_aktif: boolean; template_nama: string }) | null>;
  versionOf(templateId: number, versionId: number): Promise<(TemplateVersion & { kode: string }) | null>;
  codeExists(kode: string): Promise<boolean>;
  insert(t: { nama: string; kode: string; jenis: string; deskripsi: string | null; kodeKlasifikasi: string | null; userId: number | null }): Promise<number>;
  update(id: number, t: { nama: string; jenis: string; deskripsi: string | null; kodeKlasifikasi: string | null; aktif: boolean }): Promise<boolean>;
  addVersion(v: { templateId: number; catatan: string | null; path: string; fields: TemplateField[]; activate: boolean; userId: number | null }): Promise<{ id: number; versi: number }>;
  /** Aktifkan satu versi dan nonaktifkan lainnya. Mengembalikan nomor versi, atau null bila tidak ada. */
  activate(templateId: number, versionId: number): Promise<number | null>;
  setFields(versionId: number, fields: TemplateField[]): Promise<void>;
  /** Hapus template beserta versinya; 'dipakai' bila ada surat lama yang dibuat dari versinya. Mengembalikan path file versi bila terhapus. */
  remove(id: number): Promise<{ hasil: 'ok' | 'dipakai' | 'tidak_ada'; paths: string[] }>;
}

export type Arah = 'masuk' | 'keluar';
export interface TrashRow { arah: Arah; id: number; no_agenda: string; nomor: string | null; perihal: string; pihak: string; status: string; deleted_at: string; deleted_by_nama: string | null; delete_reason: string | null; dokumen: number }
/** Tempat sampah surat (soft delete): pindahkan, pulihkan, atau hapus permanen. */
export interface TrashRepo {
  list(): Promise<TrashRow[]>;
  find(arah: Arah, id: number): Promise<{ id: number; no_agenda: string; deleted: boolean } | null>;
  softDelete(arah: Arah, id: number, userId: number, alasan: string | null): Promise<void>;
  restore(arah: Arah, id: number): Promise<void>;
  /** Path file lampiran milik surat, sebelum surat dihapus permanen. */
  paths(arah: Arah, id: number): Promise<string[]>;
  purge(arah: Arah, id: number): Promise<void>;
}

export interface BerkasInput { nomor: string; judul: string; kode_klasifikasi: string | null; tahun: number; lokasi: string | null; keterangan: string | null }
export interface BerkasRow extends BerkasInput { id: number; aktif: boolean; jumlah_isi: number; created_at: string }
export interface BerkasIsiRow { id: number; berkas_id: number; arah: Arah; letter_id: number; urutan: number; keterangan: string | null; no_agenda: string; nomor: string | null; perihal: string; jenis: string; tanggal: string; pihak: string }
export interface BerkasFilter { q?: string; tahun: number | null; aktif: boolean | null; klasifikasi?: string }
export interface BerkasRepo {
  list(f: BerkasFilter, q: Record<string, string | undefined>): Promise<Page<BerkasRow>>;
  all(f: BerkasFilter): Promise<BerkasRow[]>;
  find(id: number): Promise<BerkasRow | null>;
  idByNomor(tahun: number, nomor: string): Promise<number | null>;
  insert(v: BerkasInput, userId: number): Promise<number>;
  update(id: number, v: BerkasInput & { aktif: boolean }): Promise<boolean>;
  setActive(id: number, aktif: boolean): Promise<boolean>;
  remove(id: number): Promise<boolean>;
  /** Isi berkas yang boleh dilihat pengguna (surat di tempat sampah tidak ikut). */
  isi(actor: Actor, berkasId: number): Promise<BerkasIsiRow[]>;
  allIsi(actor: Actor, berkasIds: number[] | null): Promise<(BerkasIsiRow & { berkas_nomor: string; berkas_judul: string })[]>;
  addIsi(berkasId: number, arah: Arah, letterId: number, userId: number, keterangan: string | null): Promise<boolean>;
  removeIsi(berkasId: number, isiId: number): Promise<boolean>;
  /** Cari surat (masuk dan keluar) yang dapat ditambahkan ke berkas, berdasarkan nomor atau perihal. */
  /** Surat yang dapat dimasukkan ke berkas, yang belum ada di berkas lebih dulu. `q` kosong = semua surat yang terlihat. */
  searchLetters(actor: Actor, q: string, berkasId: number, page: { limit: number; offset: number }): Promise<{ items: { arah: Arah; id: number; no_agenda: string; nomor: string | null; perihal: string; tanggal: string; jenis: string; sudah: boolean }[]; total: number }>;
  /** Cari surat menurut nomor agenda atau nomor surat, untuk impor isi berkas. */
  letterByRef(actor: Actor, ref: string, arah: Arah | null): Promise<{ arah: Arah; id: number }[]>;
}

/* ======================= Kueri baca (read model) ======================= */

export interface ArchiveFilter {
  arah?: 'masuk' | 'keluar'; tahun?: number | null; bulan?: number | null; from?: string | null; to?: string | null;
  jenis?: string; klasifikasi?: string; sifat?: string; instansi?: string; q?: string;
}
export type ArchiveRow = Row & { arah: 'masuk' | 'keluar'; id: number; dibuat: string; no_agenda: string; nomor: string | null; perihal: string; pihak: string; tanggal: string; jenis: string; kode_klasifikasi: string | null; sifat: string; status: string; dokumen: number };
export interface LetterInFilter { status?: string; sifat?: string; prioritas?: string; jenis?: string; klasifikasi?: string; q?: string; from: string | null; to: string | null; unit: number | null; pic: number | null; antrian?: string }
export interface DispositionFilter { scope: 'saya' | 'semua'; status?: string; prioritas?: string; q?: string; antrian?: string }
export interface TaskFilter { scope: 'saya' | 'diberikan' | 'semua'; status?: string; prioritas?: string; q?: string; antrian?: string; pic: number | null; from: string | null; to: string | null }
export interface LetterOutFilter { status?: string; mine: boolean; jenis?: string; klasifikasi?: string; antrian?: string; q?: string; from: string | null; to: string | null }

export type LetterInListRow = Row & { no_agenda: string; no_surat: string; tgl_surat: string; tgl_diterima: string; asal: string; instansi: string | null; unit_kerja: string | null; perihal: string; jenis: string; kode_klasifikasi: string | null; sifat: string; prioritas: string; status: StatusIn; sla_due: string | null; deadlines: (string | null)[] | null; pic: string | null };
export type TaskListRow = Row & { status: TaskStatus; deadline: string | null; no_agenda: string; judul: string; pic_nama: string; assigner_nama: string; prioritas: string; progress: number };
export type LetterOutListRow = Row & { status: StatusOut; no_agenda: string; nomor_surat: string | null; kode_klasifikasi: string | null; tgl_surat: string; jenis: string; tujuan: string; instansi: string | null; unit_kerja: string | null; perihal: string; pembuat: string };

export interface ListQueries<F, T extends Row = Row> {
  list(actor: Actor, f: F, page: PageQuery): Promise<Page<T>>;
  ids(actor: Actor, f: F): Promise<IdList>;
  exportRows(actor: Actor, f: F, page: PageQuery): Promise<T[]>;
}

export interface SearchFilter { q: string; from: string | null; to: string | null; status: string | null; sifat: string | null; prioritas: string | null; unit: number | null; pic: number | null; tahun: number | null }

export interface InsightQueries {
  countsIn(actor: Actor, year: number): Promise<Record<string, number>>;
  countsOut(actor: Actor, year: number): Promise<Record<string, number>>;
  awaitingDisposition(): Promise<Row[]>;
  tasksNeedingAttention(): Promise<Row[]>;
  monthly(year: number): Promise<{ masuk: Record<number, number>; selesai: Record<number, number> }>;
  perUnit(): Promise<{ unit: string; jumlah: number }[]>;
  averageDaysToFinish(): Promise<number | null>;
  notForwarded(): Promise<Row[]>;
  /** Surat masuk menunggu tinjauan dan surat keluar menunggu pemeriksaan penaklik. */
  awaitingReview(): Promise<Row[]>;
  /** Surat masuk dan keluar yang terlihat oleh pengguna dan sedang berada di tahap yang menunggu tindakan seseorang. */
  actionable(actor: Actor): Promise<{ masuk: Row[]; keluar: Row[] }>;
  lastNumber(): Promise<Row | null>;
  myTaskCounts(userId: number): Promise<Record<string, number>>;
  newDispositionsFor(actor: Actor): Promise<Row[]>;
  myNearestTasks(userId: number): Promise<(Row & { deadline: string | null })[]>;
  searchIn(actor: Actor, f: SearchFilter): Promise<(Row & { status: string; deadline: string | null })[]>;
  searchOut(actor: Actor, f: SearchFilter): Promise<(Row & { status: string })[]>;
  archiveCounts(actor: Actor): Promise<{ masuk: { tahun: number; bulan: number; n: number }[]; keluar: { tahun: number; bulan: number; n: number }[] }>;
  archiveList(actor: Actor, f: { tahun: number; bulan: number; jenis: 'masuk' | 'keluar' }): Promise<Row[]>;
  /** Cari arsip surat masuk dan keluar sekaligus dengan filter; berhalaman. */
  archiveSearch(actor: Actor, f: ArchiveFilter, q: Record<string, string | undefined>): Promise<{ items: ArchiveRow[]; total: number; page: number; pageSize: number }>;
  yearStats(actor: Actor, tahun: number): Promise<{ masuk: number; selesai: number; terlambat: number; keluar: number; disposisi: number }>;
}

export interface ReportTable { judul: string; columns: string[]; rows: unknown[][] }
export interface ReportQueries {
  build(actor: Actor, jenis: 'surat-masuk' | 'surat-keluar' | 'disposisi' | 'tindak-lanjut' | 'kinerja', from: string, to: string): Promise<ReportTable[]>;
}

/* ======================= Layanan luar ======================= */

export interface FileStorage {
  /** Periksa ekstensi dan isi (magic bytes). Mengembalikan ekstensi; melempar AppError bila ditolak. */
  validate(file: IncomingFile): string;
  save(buffer: Buffer, ext: string): Promise<string>;
  read(path: string): Promise<Buffer>;
  /** Hapus file; tidak melempar galat bila file sudah tidak ada. */
  remove(path: string): Promise<void>;
  mimeFor(ext: string): string;
}

/** Nilai untuk template: teks, atau daftar baris untuk tabel berulang. */
export type RenderValues = Record<string, string | Record<string, string>[]>;
export interface LampiranPage { judul: string; html: string; rujukan: [string, string][] }
/** Template bawaan: `docx()` membuat atau membaca file DOCX-nya. */
export interface DefaultTemplate { nama: string; kode: string; jenis: string; deskripsi: string; kode_klasifikasi?: string; docx(): Buffer }
export interface DocumentRenderer {
  extractFields(buffer: Buffer): TemplateField[];
  formatValues(fields: TemplateField[], raw: Record<string, unknown>): RenderValues;
  /**
   * richFields: isian bertipe rich yang nilainya HTML editor dan diubah menjadi paragraf/tabel Word.
   * lampiran: halaman lampiran tambahan di akhir surat (rujukan surat, judul, isi kaya).
   */
  render(template: Buffer, values: RenderValues, richFields?: string[], lampiran?: LampiranPage | null): Buffer;
  /** Template menulis nomor sebagai {{nomor_surat}}/{{nomor_klasifikasi}}: {{nomor_surat}} cukup nomor urutnya. */
  nomorIsUrut(template: Buffer): boolean;
  toHtml(docx: Buffer): Promise<string>;
  /** Halaman surat sebagai gambar (data URL), sama dengan hasil PDF; null bila tidak tersedia. */
  toPages(docx: Buffer): Promise<string[] | null>;
  toPdf(docx: Buffer): Promise<Buffer>;
  defaultTemplates(): DefaultTemplate[];
}

/** preview: gambar halaman pertama (data URL PNG) bila masukannya PDF. */
export type OcrKind = 'masuk' | 'keluar';
export interface OcrResult { fields: Record<string, { value: string; conf: number; review?: boolean }>; missing: string[]; quality: { meanConf: number; warnings: string[] } & Record<string, unknown>; text: string; preview?: string; pages?: number }
export interface OcrEngine { recognize(image: Buffer, kind?: OcrKind): Promise<OcrResult> }
export interface QrEncoder { toDataUrl(text: string, width: number): Promise<string> }
export interface PasswordHasher { hash(pw: string): Promise<string>; verify(pw: string, stored: string): Promise<boolean> }
export interface SessionTokens { create(bytes?: number): string; hash(token: string): string }
export interface RateLimiter { hit(key: string, windowMs: number, max: number): void }

/* ---------- Cadangan ---------- */

export type BackupKind = 'manual' | 'otomatis' | 'sebelum-pemulihan' | 'unggahan' | 'drive';
export interface BackupInfo { nama: string; dibuat: string; jenis: BackupKind; label: string; tabel: Record<string, number>; file: number; ukuran: number }
export interface BackupStore {
  list(): Promise<BackupInfo[]>;
  info(nama: string): Promise<BackupInfo | null>;
  /** Path absolut arsip di disk (untuk diunduh atau diunggah ke Drive). */
  path(nama: string): string;
  create(jenis: BackupKind, label?: string): Promise<BackupInfo>;
  /** Ganti seluruh data dan file dengan isi arsip. Tidak membuat cadangan pengaman sendiri; use case yang melakukannya. */
  restore(nama: string): Promise<{ tabel: Record<string, number>; file: number; dibuat: string }>;
  remove(nama: string): Promise<void>;
  /** Hapus cadangan lama sejenis, sisakan `keep` terbaru. */
  prune(jenis: BackupKind, keep: number): Promise<void>;
  receive(source: AsyncIterable<Uint8Array> | NodeJS.ReadableStream, jenis: BackupKind): Promise<BackupInfo>;
  busy(): string | null;
}

/* ---------- Google Drive dan Spreadsheet ---------- */

/** Kredensial: akun layanan (JSON dari Google Cloud) atau OAuth akun Google biasa (refresh token). */
export type GoogleAuth =
  | { mode: 'service'; client_email: string; private_key: string }
  | { mode: 'oauth'; client_id: string; client_secret: string; refresh_token: string };

export interface DriveFile { id: string; name: string; mimeType: string; size?: string; modifiedTime?: string; webViewLink?: string }
export interface SheetTable { title: string; columns: string[]; rows: unknown[][] }

export interface GoogleApi {
  /** Alamat persetujuan OAuth untuk menghubungkan akun Google. */
  authUrl(clientId: string, redirectUri: string, state: string): string;
  /** Tukar kode persetujuan dengan refresh token. */
  exchangeCode(clientId: string, clientSecret: string, code: string, redirectUri: string): Promise<{ refresh_token: string; email: string | null }>;
  /** Email akun yang terhubung (memastikan kredensial dapat dipakai). */
  whoami(auth: GoogleAuth): Promise<string>;
  folder(auth: GoogleAuth, name: string, parentId: string | null): Promise<string>;
  /** Unggah file baru, atau ganti isi file `fileId` bila diberikan. */
  upload(auth: GoogleAuth, o: { name: string; mime: string; parentId: string; body: Buffer | { path: string; size: number }; fileId?: string | null }): Promise<DriveFile>;
  list(auth: GoogleAuth, parentId: string, nameContains?: string): Promise<DriveFile[]>;
  download(auth: GoogleAuth, fileId: string): Promise<ReadableStream<Uint8Array>>;
  remove(auth: GoogleAuth, fileId: string): Promise<void>;
  /** Buat spreadsheet baru di folder; mengembalikan ID-nya. */
  createSpreadsheet(auth: GoogleAuth, title: string, parentId: string): Promise<string>;
  /** Tulis ulang setiap lembar (dibuat bila belum ada) dengan judul kolom berformat. */
  writeSheets(auth: GoogleAuth, spreadsheetId: string, tables: SheetTable[]): Promise<void>;
  spreadsheetUrl(id: string): string;
}

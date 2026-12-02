# Sistem Surat dan Disposisi

Aplikasi web untuk mengelola siklus hidup surat: surat masuk, registrasi, disposisi, penugasan, tindak lanjut, konfirmasi, pembuatan surat dari template DOCX, pencatatan surat keluar yang sudah ditandatangani dengan penomoran otomatis, sampai arsip. Dibuat dari PRD "Sistem Manajemen Surat, Disposisi, Tindak Lanjut dan Persuratan" (versi 1.0).

Konsep utama: satu surat masuk adalah satu **urusan (case)**. Disposisi, tugas, dokumen, komentar, surat balasan, dan konfirmasi menempel pada urusan itu dan tercatat di satu garis waktu.

## Teknologi

- Satu aplikasi Next.js 16 (App Router, React 19, TypeScript): halaman dan API (`src/app/api/**/route.ts`) dalam satu proses.
- Tampilan: Tailwind CSS 4, komponen gaya shadcn/ui (Radix), TanStack Query untuk data, ikon lucide, huruf Plus Jakarta Sans (disajikan sendiri, tanpa layanan luar). Ekspor Excel dengan exceljs, PDF tabel dengan pdfkit.
- Database: PostgreSQL 16, SQL langsung lewat `pg` (skema di `src/server/infrastructure/db/schema.ts`).
- OCR: Gemini AI bila `GEMINI_API_KEY` diatur, dengan cadangan tesseract.js (model bahasa Indonesia, `best_int`) dan prapengolahan sharp. PDF diubah menjadi gambar halaman pertama dengan mupdf. Opsional: server model OCR jarak jauh (lihat bagian OCR).
- DOCX: docxtemplater dan PizZip (placeholder `{{nama_field}}`), pratinjau berupa gambar halaman hasil render LibreOffice (sama dengan unduhan PDF; mammoth sebagai cadangan bila LibreOffice tidak ada), PDF lewat LibreOffice (`soffice`) bila terpasang.

## Susunan kode (clean architecture)

Ketergantungan hanya mengarah ke dalam:

```
src/domain/                 aturan murni (status, SLA, hak akses, validasi). Dipakai server dan peramban.
src/server/application/     use case + ports (antarmuka repositori dan layanan). Tidak tahu HTTP maupun SQL.
src/server/infrastructure/  implementasi ports: PostgreSQL, penyimpanan file, OCR, DOCX, QR, kripto.
src/server/container.ts     composition root: merangkai implementasi ke use case.
src/server/http/            pembungkus route: sesi, CSRF, galat ke status HTTP.
src/app/api/**/route.ts     adaptor tipis: baca permintaan, panggil satu use case, kirim JSON.
src/features/<fitur>/       halaman per fitur: api.ts (hook React Query) dan komponen halamannya.
src/components/ui/          komponen dasar (shadcn/ui), src/components/app/ komponen bersama aplikasi.
src/app/(app)/              rute halaman yang butuh login, src/app/lacak/ halaman umum pelacakan.
src/lib/                    fungsi murni lintas lapisan (header keamanan).
src/proxy.ts                CSP bernonce dan alamat yang diminta (lapisan tambahan, bukan pemeriksa izin).
test/unit/                  uji fungsi murni (npm test), test/integration/ uji melawan server hasil build.
deploy/                     Nginx, skrip deploy, cadangan, dan pemulihan. docs/ dokumentasi operasional dan ADR.
```

Batas lapisan dijaga ESLint: `src/domain` dan `src/server/application` tidak boleh mengimpor infrastruktur, konfigurasi,
`pg`, Next.js, atau React.

Saat server mulai (`src/instrumentation.ts`), konfigurasi diperiksa (`src/server/env.ts`), migrasi skema dan data awal berjalan, lalu pengingat, cadangan harian, dan sinkronisasi Google dijadwalkan.

Catatan deviasi dari PRD: PRD menyebut Prisma. Versi ini memakai `pg` dengan SQL langsung agar tidak bergantung pada unduhan mesin Prisma. Skema memakai SQL standar dan mudah dipindah ke Prisma.

## Menjalankan di komputer sendiri

Prasyarat: Node 22 atau lebih baru. PostgreSQL dan Docker **tidak wajib**.

```bash
npm run setup        # npm install + membuat .env.local (DATABASE_URL dan lainnya)
npm run dev:local    # PostgreSQL 16 tertanam + aplikasi, satu perintah. Berhenti: Ctrl+C
```

Buka http://localhost:3000 dan masuk sebagai `admin` / `surat12345`. Saat database kosong, aplikasi membuat tabel, unit, akun awal, pengaturan, dan lima template bawaan.

- PostgreSQL datang dari paket npm `embedded-postgres` (biner untuk Windows, macOS, dan Linux). Data tersimpan di `.data/postgres` dan tetap ada setelah berhenti. Hapus folder itu untuk mulai dari kosong.
- Database dan aplikasi terpisah: `npm run db` di satu jendela, `npm run dev` di jendela lain.
- Sudah punya Docker: `npm run db:docker` lalu `npm run dev`.
- Sudah punya PostgreSQL sendiri: ubah `DATABASE_URL` di `.env.local` (akun perlu hak `CREATEDB` untuk `npm test`), lalu `npm run dev`.
- Port 5432 terpakai: `DEV_DB_PORT=5433 npm run dev:local` dan ubah port di `.env.local`.
- Data contoh (perihal diawali `[CONTOH]`), saat aplikasi berjalan: `npm run seed:demo`.
- Pemeriksaan: `npm run lint`, `npm run typecheck`, `npm test` (uji unit, tanpa database), lalu `npm run build` dan `npm run test:integration` (melawan server hasil build; membuat ulang database uji, database harus menyala).
- Unduh PDF surat keluar butuh LibreOffice (opsional). Tanpanya, DOCX tetap dapat diunduh.

## Akun awal

Kata sandi awal semua akun: `surat12345` (ubah lewat `SEED_PASSWORD` sebelum pertama jalan, dan ganti setelah masuk).

| Nama pengguna | Peran |
|---|---|
| admin | Admin Sistem |
| tu | Tata Usaha |
| penaklik | Penaklik |
| pimpinan | Pimpinan |
| sekretaris | Sekretaris Pimpinan |
| kasi.data | Pejabat (Seksi Data) |
| andi, budi | Pelaksana (Seksi Data) |
| viewer | Pemantau |

Unit awal (Pimpinan, Tata Usaha, Seksi Data) dan nama instansi (`Sudin Pendidikan JP2`, kode nomor `Sudin-JP2`) hanya titik awal. Ubah di Menu Lainnya, Unit Kerja dan Pengaturan Kantor.

## Cakupan fitur

Sesuai MVP dan sebagian P1 PRD:

- Login, sesi, peran dan izin per aksi, audit log tak terhapus.
- **Alur persuratan** (lihat bagian khusus di bawah): surat masuk ditinjau penaklik, dibuatkan surat disposisi, diserahkan ke pejabat/koordinator lalu ke seksi; surat keluar dari seksi diperiksa penaklik, diparaf pejabat, ditandatangani kepala instansi lewat sekretaris pimpinan, lalu selesai.
- **Peran dan izin** (menu Peran, admin): peran adalah kumpulan izin berupa ceklis (mis. mencatat surat masuk, memaraf surat keluar, melihat laporan). Admin dapat mengubah izin tiap peran, membuat peran baru, dan menghapus peran yang tidak dipakai. Satu pengguna boleh memegang beberapa peran; izinnya digabung dan berlaku pada tindakan berikutnya tanpa masuk ulang. Peran Admin Sistem terkunci (selalu semua izin), dan sistem menolak perubahan yang menyisakan nol akun admin aktif. Peran bawaan (Tata Usaha, Penaklik, Pimpinan, Sekretaris Pimpinan, Pejabat, Pelaksana, Pemantau) dibuat sekali dan boleh diubah. Impor pengguna menerima beberapa peran dipisah koma.
- **Hapus dan nonaktifkan**: surat masuk dan keluar dipindah ke **Tempat Sampah** (soft delete, dapat dipulihkan; hapus permanen hanya admin). Instansi, unit kerja, klasifikasi, data referensi, pengguna, template, dan berkas arsip dapat **dihapus bila belum dipakai**; yang sudah dipakai ditolak dengan alasan dan cukup **dinonaktifkan** agar data lama tetap utuh.
- Surat masuk: catat dari **foto atau PDF (OCR, Gemini AI bila diaktifkan)**, manual, atau **impor Excel**; jenis surat (terbaca dari judul surat), instansi dan unit kerja pengirim, klasifikasi arsip; nomor agenda otomatis (`SM-2026-000125`), SLA dan indikator sisa waktu, kode QR, lembar disposisi cetak.
- **Kode QR tanpa login**: QR di lembar disposisi membawa pegawai yang sudah masuk ke suratnya, sedangkan orang lain (mis. pengirim) dibawa ke halaman lacak umum. Tidak ada yang diminta masuk atau membuat akun.
- **Tanda terima untuk pengirim** langsung setelah surat dicatat: kode lacak unik dan QR menuju halaman `/lacak`, siap dicetak atau dibagikan.
- **Pelacakan oleh pengirim** tanpa login (lihat bagian khusus).
- Disposisi: ke unit atau pegawai, tindakan, batas waktu, prioritas, terima, teruskan berjenjang, kembalikan dengan alasan.
- Tugas: beberapa tugas per surat, penanggung jawab, daftar periksa, progres, status delapan tahap, minta data, lampiran hasil.
- Konfirmasi ke pemberi surat dan syarat penyelesaian (tugas selesai, balasan terkirim, konfirmasi dicatat).
- **Buat Surat** (menu sendiri): pilih template DOCX, isi dengan **pratinjau berdampingan yang diperbarui saat mengetik**, lalu **unduh Word/PDF** untuk dicetak dan ditandatangani. Tidak ada yang disimpan; tombol di bawah formulir membawa perihal, tujuan, tanggal, nomor, dan klasifikasi ke pencatatan surat keluar.
  - Formulir berbagian: nomor dan tanggal (klasifikasi + nomor urut, disusun dengan pola kantor), tujuan (jabatan, instansi, unit kerja, "di"), isi, penanda tangan, dan **halaman lampiran** opsional (judul + isi dengan tabel; rujukan nomor dan tanggal surat ditulis otomatis), mis. daftar susunan panitia pada surat tugas.
  - **Template kantor** (kop Sudin Pendidikan Wilayah II) terpasang: Surat Dinas dan Balasan Permohonan PKL. Template sejenis dapat diunggah: nama placeholder yang lazim dikenali otomatis (`{{tujuan_surat}}`, `{{tempat_tujuan}}`, `{{tanggal_surat}}`, `{{nomor_urut}}`, `{{nomor_klasifikasi}}`, `{{nama_penandatangan}}`, `{{nip_penandatangan}}`, `{{jabatan_penandatangan}}`, juga dengan spasi seperti `{{ isi_surat }}`). Bila template menulis `{{nomor_surat}}/{{nomor_klasifikasi}}`, `{{nomor_surat}}` berisi nomor urutnya saja.
  - **Tabel berulang**: baris tabel yang setiap selnya berisi satu placeholder (mis. `{{no}} | {{nama_siswa}} | {{nisn}}`) menjadi isian tabel; pegawai menambah baris atau menempel langsung dari Excel, kolom nomor diisi 1, 2, 3 otomatis.
- Surat keluar dicatat dan dilacak sepanjang alurnya (lihat bagian Alur persuratan). **Berkas dapat dibaca otomatis (OCR, atau Gemini AI bila diaktifkan)** untuk mengisi nomor, tanggal, perihal, tujuan, jenis, sifat, lampiran (halaman setelah halaman pertama PDF dihitung sebagai lampiran bila tidak tertulis), klasifikasi, dan penanda tangan. Isiannya: nomor diketik sesuai surat atau diambil dari nomor urut berikutnya (atomik, tanpa nomor ganda), tujuan, perihal, sifat, penanda tangan, dan pindaian surat bertanda tangan. Status: Dicatat (menunggu penaklik) → Perlu revisi → Menunggu paraf pejabat → Menunggu tanda tangan → Selesai → Sudah dikirim (atau Dibatalkan dengan alasan). TU atau admin dapat mencatat surat lama yang sudah ditandatangani langsung sebagai Selesai. Pengiriman hanya dapat dicatat setelah surat selesai. Relasi dua arah dengan surat masuk (surat balasan).
- **Isi surat kaya**: isian isi surat memakai editor (Tiptap) dengan **tabel** (tambah/hapus baris dan kolom, gabung sel, baris judul, lebar kolom digeser), daftar berpoin dan bernomor, tebal, miring, garis bawah, coret, dan perataan. Hasilnya masuk ke DOCX dan PDF sebagai tabel dan paragraf Word asli yang mengikuti huruf dan indentasi template.
- Template (hanya admin, dari Buat Surat > Kelola Template): unggah DOCX, deteksi field otomatis, versi, aktif atau nonaktif, label dan tipe field (satu baris, beberapa baris, **teks kaya**, tanggal), pratinjau.
- **Google Drive dan Spreadsheet**: lampiran tersalin ke folder tersusun, rekap surat ke spreadsheet (lihat bagian khusus).
- **Cadangan dan pemulihan** dari aplikasi: unduh, unggah, salin ke Drive, jadwal harian, pemulihan dengan cadangan pengaman (lihat bagian khusus).
- Beranda per peran dengan daftar "Perlu tindakan Anda", notifikasi, pengingat H-3, H-1, hari H, terlambat dengan eskalasi, komentar dan `@mention`.
- **Daftar data** (surat masuk, surat keluar, pekerjaan, pengguna, unit, instansi, data referensi, pemberitahuan): tabel di layar lebar dan daftar ringkas di ponsel, tab tampilan, pencarian, **filter** (rentang tanggal, sifat, prioritas, jenis), **urutan lewat kepala kolom**, **halaman bernomor dan jumlah baris**, keadaan daftar di alamat (tombol Kembali tetap bekerja).
- **Ekspor** hasil filter yang sedang dipakai ke **CSV, Excel (.xlsx), dan PDF**: surat masuk, surat keluar, tugas, pengguna, unit, instansi, data referensi, dan setiap tabel laporan.
- **Impor Excel** dengan contoh file yang dapat diunduh: surat masuk, pengguna, unit kerja, instansi, data referensi. Setiap baris diproses sendiri; baris yang gagal dilaporkan dengan nomor baris dan alasannya.
- **Instansi dan unit kerja**: unit kerja adalah bagian dari instansi. Instansi kantor sendiri dibuat otomatis dan unit lama menjadi unitnya (dipakai untuk pengguna dan disposisi); unit instansi lain menjadi pilihan pengirim dan tujuan surat. Formulir surat masuk, surat keluar, dan Buat Surat memilih instansi lalu unit kerjanya.
- **Klasifikasi arsip** (menu Klasifikasi Arsip, Tata Usaha dan admin): kode sesuai Keputusan Gubernur, diimpor dari Excel (Kode, Nama, Keterangan). Dipakai pada nomor surat (`{klasifikasi}`; `{kode}` tetap dikenali), dikenali sendiri dari nomor surat (mis. `0779/PK.00.00`), dan untuk menyaring daftar serta arsip.
- **Data induk yang diatur admin**: instansi pengirim dan tujuan (saran saat mencatat surat), jenis surat, sifat surat, tindakan disposisi, cara mengabari pengirim, cara pengiriman surat keluar. Nilai yang dipakai sistem (sifat Biasa dan Rahasia) dikunci.
- **Identitas aplikasi** dapat diubah admin di Pengaturan > Tampilan aplikasi: nama, keterangan, judul tab peramban, deskripsi halaman, dan ikon (favicon).
- **Aksi massal**: centang beberapa baris, lalu pilih tindakan di bilah yang muncul di bawah. Server memproses satu per satu (maks 200 data); yang gagal tidak membatalkan yang lain dan alasannya ditampilkan per data.
  - Surat masuk: ajukan untuk ditinjau, arsipkan, hapus ke tempat sampah (TU); beri disposisi yang sama untuk banyak surat (pimpinan).
  - Surat keluar: catat pengiriman banyak surat sekaligus (yang belum bernomor atau belum dipindai dilewati dengan alasannya).
  - Pekerjaan: terima banyak disposisi; tandai tugas dikerjakan atau selesai; ubah batas waktu atau batalkan tugas yang Anda berikan.
  - Pengguna, instansi, data referensi: aktifkan dan nonaktifkan. Pemberitahuan: tandai dibaca.
- Tampilan terang dan gelap (ikuti perangkat atau pilih sendiri di kepala halaman). Arah desain ada di `DESIGN.md`.
- Pencarian lintas surat masuk dan keluar; **Arsip** dalam tiga bagian: **Daftar berkas** (nomor, judul, klasifikasi, tahun, lokasi simpan), **Daftar isi berkas** (surat masuk dan keluar di dalam satu berkas, dengan kategori suratnya), dan **Tabel surat** (timestamp, nomor surat, jenis surat, tanggal surat, perihal, dengan filter kategori, tahun, bulan, rentang tanggal, jenis, klasifikasi, sifat, instansi atau unit kerja, kata kunci). Tiap bagian punya **impor Excel dan ekspor CSV, Excel, PDF**; laporan dengan grafik dan ekspor CSV, Excel, dan PDF.
- Keamanan: hash scrypt, cookie `HttpOnly` `SameSite=Strict`, header CSRF, pembatas laju, CSP, validasi ekstensi dan isi file, file di `storage/private` yang hanya terbuka lewat endpoint berizin, kueri berparameter, urutan kolom lewat daftar putih, CSV dengan perlindungan injeksi rumus.


### Pembaruan antarmuka

- **Menu samping dapat dilipat** (tombol di dasar menu; pilihan diingat per peramban).
- **Pekerjaan Saya** dibuka di tab **Perlu tindakan**: surat masuk dan keluar yang menunggu Anda (ajukan, tinjau, disposisikan, periksa, paraf, unggah bertanda tangan, catat pengiriman), masing-masing dengan tindakan yang boleh Anda lakukan sesuai izin peran. Disposisi dan tugas juga menampilkan tindakannya.
- **Catatan Kegiatan** (audit, tidak dapat diubah): kalimat kegiatan yang jelas, rincian tiap catatan, saringan pelaku, kelompok kegiatan, dan tanggal, tautan ke suratnya, dan ekspor Excel/PDF/CSV.
- **Surat masuk**: tidak ada isian klasifikasi; kodenya diambil dari nomor surat (bila terdaftar di Klasifikasi Arsip). Susunan formulir sama dengan surat keluar.
- **Unit kerja** yang hanya punya pengguna nonaktif dapat dihapus (penggunanya dilepas dari unit); jumlah pengguna nonaktif ditampilkan.
- **Tambah surat ke berkas**: daftar surat langsung tampil (10 per halaman), kata kunci hanya mempersempit.
- **Buat Surat**: isian pejabat di template (mis. "Nama Kepala Sudin", "NIP Kepala Sudin") terisi dari akun penanda tangan yang dipilih; bila datanya kosong diisi manual.
- **Ikon aplikasi**: favicon dibuat persegi dan dipangkas dari ikon unggahan (32, 64, 180 px).

## Alur persuratan

Surat masuk:

1. **Tata Usaha** mencatat surat (foto/PDF/manual/impor), lalu **Ajukan untuk Ditinjau**.
2. **Penaklik** meninjau: **Setujui**, atau **Perlu revisi** dengan catatan. Surat kembali ke TU (status *Perlu revisi*).
3. Revisi dilakukan lewat **Ubah/Revisi Surat**: TU memperbaiki data, mengunggah berkas revisi, dan mencentang *Ajukan kembali*. Berkas lama tetap tersimpan sebagai versi sebelumnya.
4. Setelah disetujui, TU atau penaklik mencetak lembar disposisi, lalu **mengunggah surat disposisi** yang sudah ditandatangani (kategori Surat Disposisi). Bila perlu direvisi, unggah versi baru.
5. **Serahkan Disposisi** kepada pejabat/koordinator (disposisi pertama baru dapat diserahkan setelah surat disposisi diunggah). Bila ada kekeliruan, pejabat **mengembalikan** disposisi dengan alasan; surat kembali menunggu surat disposisi, yang direvisi dan diunggah ulang.
6. **Pejabat** menerima dan meneruskan disposisi ke seksi, menugaskan pelaksana. Penyelesaian seperti sebelumnya (tugas selesai, balasan selesai, konfirmasi ke pengirim).

Surat keluar:

1. **Seksi** (pelaksana, pejabat, TU) mencatat dan mengunggah drafnya di Surat Keluar. Status *Dicatat, menunggu pemeriksaan penaklik*.
2. **Penaklik** memeriksa: **Setujui** (draf wajib sudah diunggah), atau **Perlu revisi**. Pembuat merevisi data, mengunggah draf baru, dan mengajukan kembali.
3. **Pejabat** (atau pimpinan) memeriksa surat fisik dan memaraf; **pindaian surat berparaf diunggah**. Bila perlu revisi, dikembalikan ke pembuat dan setelah diperbaiki kembali ke pejabat.
4. Surat fisik berparaf diserahkan ke **sekretaris pimpinan** untuk ditandatangani kepala instansi (*Menunggu tanda tangan*).
5. **Sekretaris pimpinan** (atau TU) mengunggah pindaian surat bertanda tangan dan mengisi nomor bila belum ada. Status **Selesai**. Pengiriman ke tujuan boleh dicatat setelahnya.

Setiap langkah tercatat di riwayat surat dan notifikasi dikirim ke pemegang peran berikutnya. Peran **Penaklik** dan **Sekretaris Pimpinan** (dan peran lain) ditetapkan admin di menu **Peran** atau **Pengguna**. Akun yang sudah ada tidak berubah; surat keluar lama yang sudah dipindai bertanda tangan menjadi *Selesai*, yang lain *Dicatat*.

## OCR surat masuk dari foto

Surat Masuk, Catat Surat Masuk, lalu Ambil Foto Surat atau Pilih Foto yang Sudah Ada. Foto halaman pertama surat (kamera ponsel atau galeri), atau unggah PDF surat. Sistem membaca nomor surat, tanggal, perihal, sifat, lampiran, instansi, alamat, dan pengirim. Di layar lebar foto tampil di samping formulir. Isian yang keyakinannya di bawah 85% atau tidak terbaca diberi latar kuning. **Hasil hanyalah usulan: pengguna wajib memeriksa lalu menyimpan sendiri.**

PDF (maks 12 MB, sama dengan foto) diubah dahulu menjadi gambar halaman pertama (sekitar 2200 px, dengan MuPDF), lalu dibaca seperti foto. Gambar itu juga dikirim kembali sebagai pratinjau (`preview`, data URL PNG) agar tampil di samping formulir. Halaman lain tidak dibaca. PDF yang dikunci kata sandi, kosong, atau rusak ditolak dengan pesan yang jelas.

Pipeline: koreksi orientasi EXIF, ubah ke 2400 px, ratakan pencahayaan, pangkas tepi kertas, hilangkan derau, luruskan kemiringan, binarisasi, lalu Tesseract (bahasa Indonesia). Teks diurai dengan aturan khusus surat dinas (perbaikan salah baca angka romawi, 0 dan O, 1 dan l, nama bulan yang salah baca). Bila hasil pertama kurang lengkap, dicoba dua pemetaan lain dan diambil yang terbaik. Satu foto dibatasi 45 detik.

### Gemini (opsional)

Untuk foto yang sulit (miring, berbayang, cap tumpang tindih), Gemini dari Google biasanya jauh lebih akurat daripada Tesseract. Buat kunci API di Google AI Studio, lalu set

```
GEMINI_API_KEY=kunci-anda
GEMINI_MODEL=gemini-2.5-flash   # bawaan
OCR_ENGINE=auto                 # bawaan: Gemini dipakai bila kunci ada. gemini = selalu Gemini
OCR_FALLBACK=on                 # bila Gemini gagal (jaringan, kuota, batas waktu OCR_TIMEOUT_SEC), jatuh ke Tesseract
# GEMINI_BASE_URL=...           # hanya untuk proxy atau uji
```

Aplikasi memanggil REST `generateContent` dengan foto (atau gambar halaman pertama PDF) dan meminta jawaban JSON berisi isian yang sama (nomor, tanggal, perihal, sifat, lampiran, instansi, alamat, pengirim) beserta perkiraan keyakinan per isian. Nilainya dinormalkan dengan aturan yang sama (tanggal ke YYYY-MM-DD, sifat ke Biasa, Segera, Penting, atau Rahasia). Bila Gemini gagal dan cadangan aktif, Tesseract dipakai dan pengguna melihat peringatan "Gemini tidak dapat dipakai, memakai pembaca bawaan".

**Privasi:** dengan Gemini, foto atau PDF surat dikirim ke server Google. Jangan aktifkan untuk instansi yang tidak mengizinkan dokumen keluar dari jaringannya, dan periksa ketentuan data pada paket API yang dipakai. Kunci API tidak pernah dicatat di log.

Keyakinan dari Gemini adalah perkiraan model sendiri, bukan skor yang terukur. **Hasilnya tetap usulan: pengguna wajib memeriksa setiap isian sebelum menyimpan.** Adaptor ini diuji dengan server tiruan; ukur dahulu pada surat Anda sendiri.

### Akurasi

Diukur dengan `scripts/ocr/gen-ocr-corpus.py` (membuat surat sintetis beserta kunci jawaban) dan `npm run bench:ocr` (`scripts/ocr/bench-ocr.test.ts`). Hasil terakhir ada di bagian "Hasil pengukuran" di bawah. Catatan jujur: korpus sintetis memakai satu keluarga huruf dan tata letak surat dinas yang rapi, sehingga **akurasi pada surat sungguhan dapat lebih rendah**, terutama untuk cap tumpang tindih, tulisan tangan, kop berwarna, dan foto miring atau berbayang berat. Karena itu sistem menandai isian yang kurang yakin dan tidak pernah menyimpan otomatis. Untuk mengukur pada surat Anda sendiri, taruh foto dan kunci jawabannya dalam format `truth.json` yang sama lalu jalankan `OCR_CORPUS=<folder> npm run bench:ocr`.

### Hasil pengukuran

Korpus sintetis: 30 surat dinas (8 isian utama per surat: nomor surat, tanggal, instansi, alamat, perihal, sifat, lampiran, pengirim), masing-masing dalam tiga kondisi. Akurasi = isian yang cocok persis dengan kunci jawaban (tanpa membedakan huruf besar kecil dan spasi). Dijalankan pada CPU biasa, sekitar 3 detik per foto.

| Kondisi | Contoh | Akurasi isian | Kemiripan karakter | Salah dan tidak ditandai |
|---|---|---|---|---|
| A: pindaian bersih | PNG 1654 px | **99,2%** | 100,0% | 0 dari 2 salah |
| B: foto ponsel baik | JPEG 2300 px, miring sampai 2 derajat, bayangan, sedikit buram dan berderau | **97,9%** | 99,5% | 0 dari 5 salah |
| C: foto buruk | 1250 px, miring sampai 4 derajat, buram, berderau, JPEG kualitas 45 (10 surat) | 16,3% | 26,9% | 2 dari 67 salah |

Kesimpulan jujur: untuk foto jelas dan lurus, di atas 90% dan hampir semua kesalahan yang tersisa ditandai kuning (kurang yakin) sehingga terlihat oleh pemeriksa. Untuk foto buruk, mesin ini **tidak** mencapai 90%; sistem memperingatkan di awal ("foto berderau", "resolusi rendah", "belum terbaca: ...") dan hampir semua kesalahan tetap ditandai. Pengukuran pada surat sungguhan belum dilakukan.

### Mesin OCR model (opsional)

[baidu/Unlimited-OCR](https://github.com/baidu/Unlimited-OCR) (MIT) adalah model parsing dokumen (berbasis DeepSeek-OCR) yang dapat dijalankan sendiri dengan vLLM atau SGLang. Aplikasi ini dapat memakainya sebagai mesin pengganti: jalankan modelnya di server GPU NVIDIA, lalu set

```
OCR_ENGINE=remote
OCR_URL=http://alamat-server-gpu:10000
OCR_MODEL=Unlimited-OCR        # nama model pada server
OCR_FALLBACK=on                # bila server mati, jatuh ke Tesseract
# parameter tambahan sesuai server, mis. SGLang: OCR_EXTRA_JSON={"images_config":{"image_mode":"base"}}
```

Aplikasi mengirim foto dan perintah `document parsing.` ke `/v1/chat/completions`, lalu mengurai keluaran Markdown dengan penguraian yang sama. Model ini tidak memberi skor keyakinan per baris, jadi pemeriksaan manual tetap wajib. **Belum diuji dengan model aslinya di lingkungan ini (tidak ada GPU)**; adaptor diuji dengan server tiruan. Ukur dahulu dengan `npm run bench:ocr` pada data surat Anda sebelum memutuskan memakainya.

## Pelacakan progres oleh pengirim surat

Halaman publik `/lacak` (tanpa login) agar pengirim dapat memantau suratnya. Dipilih **kode acak 100 bit**, bukan nomor surat atau nomor agenda, karena nomor mudah ditebak. Kode ditampilkan sebagai `7K2M-9QXA-4TBD-H3WN-5RFP` dan dapat dibuka lewat tautan `/lacak/<kode>` atau diketik di `/lacak`.

- Tersedia di halaman surat masuk, bagian "Yang juga bisa Anda lakukan", Pelacakan oleh Pengirim (TU, admin, dan pimpinan melihat; hanya TU dan admin dapat menonaktifkan atau membuat ulang kode).
- Pengirim hanya melihat nomor surat milik mereka sendiri, enam tahapan umum dengan tanggal, dan tanggal pembaruan. Tidak ada perihal, nama pegawai, instruksi, atau catatan internal.
- Pembatas laju 30 percobaan per 10 menit per alamat IP. Kode salah, dinonaktifkan, atau kedaluwarsa memberi jawaban yang sama persis.
- Surat berstatus Rahasia: pelacakan mati secara bawaan.
- Kedaluwarsa otomatis 30 hari setelah surat selesai. Kode dapat dibuat ulang kapan saja (kode lama langsung mati).
- Respons `no-store`, `noindex`, tanpa referrer.

## Isi surat dengan tabel

Template bawaan memakai isian `isi_surat`/`isi` bertipe **Teks kaya**. Untuk template unggahan sendiri, setiap placeholder yang namanya diawali `isi` atau `uraian` otomatis menjadi teks kaya; tipe isian lain dapat diubah admin di halaman template (Atur Isian). Letakkan placeholder sendirian di paragrafnya (misalnya `{{isi_surat}}`) agar isinya menjadi paragraf, daftar, dan tabel Word yang mewarisi huruf, ukuran, indentasi, dan jarak paragraf itu. Bila placeholder berada di tengah kalimat, isinya disisipkan sebagai baris teks (tabel menjadi kolom dipisah tab). Isian lama berupa teks biasa tetap tampil seperti sebelumnya.

## Google Drive dan Spreadsheet

Admin > **Google Drive & Sheets**. Dua cara terhubung:

- **Akun Google kantor (Gmail biasa)**, paling mudah. Di *OAuth consent screen*, isi *Privacy policy* dengan `https://alamat-anda/policy` dan *Terms of service* dengan `https://alamat-anda/tos` (halaman publik bawaan aplikasi; nama dan alamat kantor diambil dari Pengaturan > Identitas kantor). Di Google Cloud Console aktifkan Google Drive API dan Google Sheets API, buat *OAuth client ID* jenis *Web application*, tambahkan alamat pengalihan yang tertera di halaman (`https://alamat-anda/api/google/callback`), lalu tempel Client ID dan Secret dan tekan **Hubungkan Akun Google**. Aplikasi hanya meminta izin `drive.file` (hanya file yang dibuatnya sendiri) dan `spreadsheets`.
- **Akun layanan** (Google Workspace). Unggah kunci JSON akun layanan dan tempel tautan folder di **Shared Drive** yang anggotanya memuat email akun layanan. Akun layanan tidak punya ruang Drive sendiri, jadi folder biasa di My Drive ditolak Google.

Susunan di Drive: `Sistem Surat/Surat Masuk/2026/10 Oktober/SM-2026-000123 Perihal/…`, `Surat Keluar/…`, dan `Cadangan/`. File yang sudah tersalin dicatat (`attachments.drive_file_id`) sehingga tidak diunggah ulang; mengganti folder tujuan membuat semua file disalin lagi ke folder baru. Spreadsheet `Rekap Sistem Surat` berisi lembar Ringkasan, Surat Masuk, Surat Keluar, Tugas, dan Instansi dengan baris judul berwarna, dibekukan, dan bersaring. Lembar-lembar itu ditulis ulang setiap sinkronisasi, jadi catatan tambahan sebaiknya di lembar lain.

Sinkronisasi berjalan saat ditekan atau otomatis (setiap 1, 3, 6, 12, atau 24 jam), maksimal 300 file per putaran. Rahasia (Client Secret, refresh token, kunci privat) disimpan di database dan tidak pernah dikirim ke peramban.

Diuji dengan server Google tiruan (`test/support/fake-google.ts`): token JWT dan OAuth, folder, unggah biasa dan bersambung, unduh, lembar, dan format. **Belum diuji melawan akun Google sungguhan di lingkungan pengembangan ini.** Coba dulu dengan folder dan spreadsheet uji.

## Cadangan dan pemulihan

Admin > **Cadangan Data**.

- **Isi cadangan**: satu file `.tar.gz` berisi seluruh tabel (diambil dalam satu transaksi agar saling cocok), semua file lampiran dan template, dan `manifest.json`. Sesi login tidak ikut. Karena memuat seluruh data, termasuk kata sandi ter-hash dan kredensial Google yang tersimpan, perlakukan file cadangan sebagai rahasia. Cadangan berada di `BACKUP_DIR` (bawaan `storage/backups`, di Docker `/data/backups`).
- **Buat cadangan**: tekan Buat Cadangan Sekarang, atau atur **cadangan otomatis harian** (jam, jumlah yang disimpan, salinan ke Google Drive).
- **Unduh** untuk disimpan di luar server, atau **Salin ke Google Drive**.
- **Pulihkan**: dari daftar, dari file yang diunggah (diperiksa dulu), atau dari folder Cadangan di Drive. Admin harus mengetik `PULIHKAN`. Sebelum mengganti data, sistem membuat **cadangan pengaman** dari keadaan sekarang. Database diganti dalam satu transaksi (gagal di tengah berarti tidak ada yang berubah), lalu folder file ditukar. Semua pengguna perlu masuk lagi. Sambungan Google dan jadwal cadangan dipertahankan. Cadangan dari versi aplikasi lama dapat dipulihkan karena kolom baru memakai nilai bawaan dan migrasi dijalankan ulang.
- `STORAGE_DIR` dan folder sementara pemulihan harus berada di disk yang sama (folder ditukar dengan rename). Jangan memasang `STORAGE_DIR` sebagai titik mount tersendiri; pasang folder induknya (Docker: volume `/data`).
- Cadangan dari luar aplikasi (cron, `pg_dump` + checksum, `--verify`): `deploy/backup.sh` dan `deploy/restore.sh`, lihat [docs/deployment.md](docs/deployment.md).

## Belum ada (di luar MVP, sesuai fase PRD)

Delegasi kewenangan, persetujuan berjenjang yang dapat dikonfigurasi, kalender, notifikasi email dan browser, PWA dan antrean offline, pencarian isi dokumen, TTE, fitur AI selain pembacaan surat.

Unduh PDF surat keluar membutuhkan LibreOffice di server. Tanpa itu, endpoint mengembalikan pesan jelas dan DOCX tetap dapat diunduh.

## Deploy produksi (Docker)

Ringkas (rincian di [docs/deployment.md](docs/deployment.md)):

```bash
cp deploy/env.production.example .env && chmod 600 .env   # APP_URL, POSTGRES_PASSWORD, APP_IMAGE, pilihan reverse proxy
docker compose pull && docker compose up -d               # image siap jadi dari ghcr.io, migrasi otomatis saat menyala
deploy/deploy.sh                                          # pembaruan: cadangan → tarik → naikkan → tunggu sehat
```

- Image `ghcr.io/sudinpendidikanjp2-del/surat-web-app` terbit otomatis dengan nomor versi yang naik setiap publikasi,
  hanya setelah CI lolos. Berjalan sebagai pengguna non-root, `cap_drop: ALL`, database di jaringan internal.
- Reverse proxy: Nginx bawaan (`COMPOSE_PROFILES=nginx`: TLS, batas laju, batas unggah), proxy di host, atau proxy berbentuk
  container lewat `docker-compose.proxy.yml`. Di dalam container aplikasi selalu di port 3000.
- Cadangan dari luar aplikasi: `deploy/backup.sh` (cron), uji dengan `deploy/restore.sh --verify`.
- Perintah operasional: `docker compose exec app sisurat reset-password admin`.

Dokumen lain: [runbook operasional](docs/operasional.md), [keamanan](docs/keamanan.md),
[keputusan arsitektur](docs/adr/0001-arsitektur-dan-deployment.md).

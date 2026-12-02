/* eslint-disable @typescript-eslint/no-explicit-any */
import { afterAll, beforeAll, test } from 'vitest';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import * as demoModule from '../../scripts/demo.mjs';
import { startServer, type TestServer } from './support/server';

/** Hapus dan tempat sampah, peran, berkas arsip, dan pola nomor dengan klasifikasi. */
const demo: any = demoModule;
const S: any = demo.Session;
let srv: TestServer; let url: string;
let s: Record<string, any>;

const expectStatus = async (p: Promise<unknown>, status: number) => assert.rejects(p, (e: any) => { assert.equal(e.status, status, e.message); return true; });
const form = (obj: Record<string, string>, file?: string) => { const f = new FormData(); for (const [k, v] of Object.entries(obj)) f.append(k, v); if (file) f.append('files', new Blob(['%PDF-1.4 x']), file); return f; };
const letterIn = (n: string, extra: Record<string, string> = {}) => form({ no_surat: `AA/${n}`, tgl_surat: '2026-10-01', tgl_diterima: '2026-10-08', asal: `Pengirim ${n}`, perihal: `[UJI] ${n}`, ...extra });
const xlsx = async (rows: string[][]) => {
  const wb = new ExcelJS.Workbook(); const ws = wb.addWorksheet('Data'); for (const r of rows) ws.addRow(r);
  const f = new FormData(); f.append('file', new Blob([new Uint8Array(Buffer.from(await wb.xlsx.writeBuffer()))]), 'impor.xlsx'); return f;
};

beforeAll(async () => {
  srv = await startServer('surat_test6');
  url = srv.url;
  s = Object.fromEntries(await Promise.all(['admin', 'tu', 'penaklik', 'pimpinan', 'sekretaris', 'kasi.data', 'andi', 'viewer'].map((n) => new S(url, n).login().then((x: any) => [n, x]))));
});
afterAll(async () => { await srv?.stop(); });

test('surat masuk: dipindah ke tempat sampah, hilang dari daftar dan arsip, dapat dipulihkan; hapus permanen hanya admin', async () => {
  const li = await s.tu.call('POST', '/api/letters-in', letterIn('SAMPAH'));
  assert.equal((await s.tu.get('/api/arsip/cari?q=SAMPAH')).total, 1);
  await expectStatus(s.andi.call('DELETE', `/api/letters-in/${li.id}`), 403);
  await s.tu.call('DELETE', `/api/letters-in/${li.id}`, { alasan: 'Salah catat' });
  await expectStatus(s.tu.get(`/api/letters-in/${li.id}`), 404);
  assert.equal((await s.tu.get('/api/arsip/cari?q=SAMPAH')).total, 0);
  assert.equal((await s.tu.get('/api/letters-in?q=SAMPAH')).total, 0);
  const trash = await s.tu.get('/api/sampah');
  assert.ok(trash.some((x: any) => x.arah === 'masuk' && x.id === li.id && x.delete_reason === 'Salah catat'));
  await expectStatus(s.andi.get('/api/sampah'), 403);
  await expectStatus(s.tu.call('DELETE', `/api/sampah/masuk/${li.id}`), 403);
  await s.tu.post(`/api/sampah/masuk/${li.id}/pulihkan`);
  assert.equal((await s.tu.get('/api/letters-in?q=SAMPAH')).total, 1);
  // Surat yang sudah diproses tidak dapat dihapus TU, hanya admin; hapus permanen mensyaratkan sudah di tempat sampah.
  await demo.readyForDisposition(s, li.id);
  await expectStatus(s.tu.call('DELETE', `/api/letters-in/${li.id}`), 403);
  await expectStatus(s.admin.call('DELETE', `/api/sampah/masuk/${li.id}`), 409);
  await s.admin.call('DELETE', `/api/letters-in/${li.id}`);
  const files = (await srv.pool.query('SELECT count(*)::int AS n FROM attachments WHERE letter_in_id=$1', [li.id])).rows[0].n;
  assert.ok(files >= 1);
  await s.admin.call('DELETE', `/api/sampah/masuk/${li.id}`);
  assert.equal((await srv.pool.query('SELECT count(*)::int AS n FROM letters_in WHERE id=$1', [li.id])).rows[0].n, 0);
  assert.equal((await srv.pool.query('SELECT count(*)::int AS n FROM attachments WHERE letter_in_id=$1', [li.id])).rows[0].n, 0);
});

test('surat keluar: soft delete oleh pembuat selama masih di tahap awal, dan massal', async () => {
  const a = await s.andi.call('POST', '/api/letters-out', form({ nomor_mode: 'nanti', perihal: '[UJI] Hapus A', tujuan: 'K', tgl_surat: '2026-10-08' }));
  const b = await s.andi.call('POST', '/api/letters-out', form({ nomor_mode: 'nanti', perihal: '[UJI] Hapus B', tujuan: 'K', tgl_surat: '2026-10-08' }));
  await s.andi.call('DELETE', `/api/letters-out/${a.id}`);
  await expectStatus(s.andi.get(`/api/letters-out/${a.id}`), 404);
  const r = await s.tu.post('/api/letters-out/bulk/hapus', { ids: [b.id, 999999] });
  assert.equal(r.ok, 1); assert.equal(r.gagal, 1);
  const back = await s.tu.post('/api/sampah/keluar/bulk/pulihkan', { ids: [a.id, b.id] });
  assert.equal(back.ok, 2);
  assert.equal((await s.tu.get('/api/letters-out?q=Hapus')).total, 2);
});

test('data induk: hapus bila belum dipakai, selain itu ditolak dengan saran menonaktifkan', async () => {
  // Instansi
  const baru = await s.tu.post('/api/instansi', { nama: 'Instansi Uji Hapus' });
  await s.tu.call('DELETE', `/api/instansi/${baru.id}`);
  const dipakai = await s.tu.post('/api/instansi', { nama: 'Instansi Dipakai Uji' });
  await s.tu.call('POST', '/api/letters-in', letterIn('INST', { instansi: 'Instansi Dipakai Uji' }));
  await expectStatus(s.tu.call('DELETE', `/api/instansi/${dipakai.id}`), 409);
  const own = (await s.tu.get('/api/instansi?pageSize=100')).items.find((x: any) => x.milik_sendiri);
  await expectStatus(s.tu.call('DELETE', `/api/instansi/${own.id}`), 409);
  // Klasifikasi
  const k = await s.tu.post('/api/klasifikasi', { kode: 'UJ.01.01', nama: 'Uji hapus' });
  await s.tu.call('DELETE', `/api/klasifikasi/${k.id}`);
  const k2 = await s.tu.post('/api/klasifikasi', { kode: 'UJ.02.02', nama: 'Dipakai' });
  await s.tu.call('POST', '/api/letters-in', letterIn('KLAS', { kode_klasifikasi: 'UJ.02.02' }));
  await expectStatus(s.tu.call('DELETE', `/api/klasifikasi/${k2.id}`), 409);
  const bulk = await s.tu.post('/api/klasifikasi/bulk/hapus', { ids: [k2.id] });
  assert.equal(bulk.gagal, 1);
  // Referensi: nilai dipakai sistem dan nilai terpakai tidak dapat dihapus
  const refs = await s.admin.get('/api/referensi?kategori=sifat&semua=1');
  const biasa = refs.sifat.find((x: any) => x.nilai === 'Biasa');
  await expectStatus(s.admin.call('DELETE', `/api/referensi/${biasa.id}`), 400);
  const r1 = await s.admin.post('/api/referensi', { kategori: 'jenis_surat', nilai: 'Jenis Uji Hapus' });
  await s.admin.call('DELETE', `/api/referensi/${r1.id}`);
  const r2 = await s.admin.post('/api/referensi', { kategori: 'jenis_surat', nilai: 'Jenis Uji Dipakai' });
  await s.tu.call('POST', '/api/letters-in', letterIn('JENIS', { jenis: 'Jenis Uji Dipakai' }));
  await expectStatus(s.admin.call('DELETE', `/api/referensi/${r2.id}`), 409);
  await expectStatus(s.tu.call('DELETE', `/api/referensi/${r1.id}`), 403);
  // Unit kerja
  const units = await s.admin.get('/api/units');
  const data = units.find((u: any) => u.kode === 'DATA');
  await expectStatus(s.admin.call('DELETE', `/api/units/${data.id}`), 409);
  const u = await s.admin.post('/api/units', { nama: 'Seksi Uji Kosong', kode: 'SUK' });
  await s.admin.call('DELETE', `/api/units/${u.id}`);
  // Pengguna: akun baru tanpa riwayat dapat dihapus; yang punya riwayat tidak
  const nu = await s.admin.post('/api/users', { username: 'uji.hapus', nama: 'Uji Hapus', roles: ['pelaksana'], password: 'RahasiaUji123' });
  await s.admin.call('DELETE', `/api/users/${nu.id}`);
  const users = await s.admin.get('/api/users/options');
  await expectStatus(s.admin.call('DELETE', `/api/users/${users.find((x: any) => x.username === 'andi').id}`), 409);
  await expectStatus(s.admin.call('DELETE', `/api/users/${users.find((x: any) => x.username === 'admin').id}`), 400);
  await expectStatus(s.tu.call('DELETE', `/api/users/${nu.id}`), 403);
});

test('template: dapat dihapus bila belum dipakai surat', async () => {
  const list = await s.admin.get('/api/templates');
  assert.ok(list.length > 0);
  const t = list[0];
  await s.admin.call('DELETE', `/api/templates/${t.id}`);
  assert.ok(!(await s.admin.get('/api/templates')).some((x: any) => x.id === t.id));
  await expectStatus(s.tu.call('DELETE', `/api/templates/${list[1].id}`), 403);
});

test('peran: ceklis izin, buat dan ubah peran, beberapa peran per pengguna, dan pengamanan admin', async () => {
  const d = await s.admin.get('/api/peran');
  assert.ok(d.katalog.length > 10 && d.kelompok.length > 3);
  assert.deepEqual(d.peran.map((r: any) => r.kode).sort(), ['pejabat', 'pelaksana', 'penaklik', 'pimpinan', 'sekretaris', 'superadmin', 'tu', 'viewer']);
  const byKode = (k: string) => d.peran.find((r: any) => r.kode === k);
  assert.ok(byKode('penaklik').anggota_daftar.some((m: any) => m.username === 'penaklik'));
  assert.equal(byKode('superadmin').terkunci, true);
  assert.ok(byKode('penaklik').izin.includes('surat.tinjau'));
  await expectStatus(s.tu.get('/api/peran'), 403);

  // Satu pengguna dengan dua peran: izinnya digabung, dan berlaku seketika tanpa masuk ulang.
  const nu = await s.admin.post('/api/users', { username: 'calon.penaklik', nama: 'Calon Penaklik', role_ids: [byKode('pelaksana').id], password: 'RahasiaUji123' });
  const baru = await new S(url, 'calon.penaklik').login('RahasiaUji123');
  const izinAwal = (await baru.get('/api/auth/me')).user.permissions;
  assert.ok(izinAwal.includes('keluar.tulis') && !izinAwal.includes('surat.tinjau'));
  const r = await s.admin.post('/api/peran/tetapkan', { role_id: byKode('penaklik').id, ids: [nu.id], aksi: 'tambah' });
  assert.equal(r.ok, 1);
  const gabung = (await baru.get('/api/auth/me')).user;
  assert.deepEqual(gabung.roles.map((x: any) => x.kode).sort(), ['pelaksana', 'penaklik']);
  assert.ok(gabung.permissions.includes('keluar.tulis') && gabung.permissions.includes('surat.tinjau'));
  assert.equal((await s.admin.post('/api/peran/tetapkan', { role_id: byKode('penaklik').id, ids: [nu.id], aksi: 'cabut' })).ok, 1);
  assert.ok(!(await baru.get('/api/auth/me')).user.permissions.includes('surat.tinjau'));

  // Pengaman: akun sendiri, peran tak dikenal, dan bukan admin.
  const self = (await s.admin.get('/api/users/options')).find((x: any) => x.username === 'admin').id;
  assert.equal((await s.admin.post('/api/peran/tetapkan', { role_id: byKode('viewer').id, ids: [self], aksi: 'tambah' })).gagal, 1);
  assert.equal((await s.admin.post('/api/peran/tetapkan', { role_id: 99999, ids: [nu.id], aksi: 'tambah' })).gagal, 1);
  await expectStatus(s.tu.post('/api/peran/tetapkan', { role_id: byKode('viewer').id, ids: [self] }), 403);
  await expectStatus(s.admin.put(`/api/users/${self}`, { nama: 'Admin Sistem', role_ids: [byKode('pelaksana').id] }), 400);
  await expectStatus(s.admin.put(`/api/users/${nu.id}`, { nama: 'Calon Penaklik', role_ids: [] }), 400);

  // Peran baru: dibuat, diubah, nama ganda dan izin asing ditolak, yang terkunci tidak dapat diubah, hapus hanya bila tidak dipakai.
  const p = await s.admin.post('/api/peran', { nama: 'Operator Arsip', ringkas: 'Hanya arsip', izin: ['arsip.kelola', 'dokumen.buka'] });
  assert.match(p.kode, /^operator-arsip/);
  await expectStatus(s.admin.post('/api/peran', { nama: 'operator arsip', izin: [] }), 409);
  await expectStatus(s.admin.post('/api/peran', { nama: 'Ngawur', izin: ['terbang.bebas'] }), 400);
  await expectStatus(s.tu.post('/api/peran', { nama: 'Peran TU', izin: [] }), 403);
  await s.admin.post('/api/peran/tetapkan', { role_id: p.id, ids: [nu.id], aksi: 'tambah' });
  assert.ok((await baru.get('/api/auth/me')).user.permissions.includes('arsip.kelola'));
  await s.admin.put(`/api/peran/${p.id}`, { nama: 'Operator Arsip', ringkas: 'Hanya arsip', izin: ['dokumen.buka'] });
  assert.ok(!(await baru.get('/api/auth/me')).user.permissions.includes('arsip.kelola'));
  await expectStatus(s.admin.put(`/api/peran/${byKode('superadmin').id}`, { nama: 'Admin Sistem', izin: [] }), 403);
  await expectStatus(s.admin.call('DELETE', `/api/peran/${byKode('superadmin').id}`), 403);
  await expectStatus(s.admin.call('DELETE', `/api/peran/${p.id}`), 409);
  await s.admin.post('/api/peran/tetapkan', { role_id: p.id, ids: [nu.id], aksi: 'cabut' });
  await s.admin.call('DELETE', `/api/peran/${p.id}`);
  assert.ok(!(await s.admin.get('/api/peran')).peran.some((x: any) => x.id === p.id));

  // Mencabut izin admin dari peran hingga tak ada admin tersisa ditolak.
  const adm = await s.admin.post('/api/peran', { nama: 'Pengelola', izin: ['admin'] });
  await s.admin.post('/api/peran/tetapkan', { role_id: adm.id, ids: [nu.id], aksi: 'tambah' });
  assert.ok((await baru.get('/api/auth/me')).user.permissions.includes('admin'));
  await s.admin.put(`/api/peran/${adm.id}`, { nama: 'Pengelola', izin: ['dokumen.buka'] });
  assert.ok(!(await baru.get('/api/auth/me')).user.permissions.includes('admin'));
});

test('pola nomor surat: {klasifikasi} diterima, bagian tak dikenal ditolak, {kode} lama dinormalkan', async () => {
  await expectStatus(s.admin.put('/api/settings/penomoran', { format: '{urut}/{ngawur}', kode_default: '000', digits: 3 }), 400);
  await expectStatus(s.admin.put('/api/settings/penomoran', { format: '{klasifikasi}/{tahun}', kode_default: '000', digits: 3 }), 400);
  await s.admin.put('/api/settings/penomoran', { format: '{urut}/{kode}/{unit}/{tahun}', kode_default: '000', digits: 4 });
  assert.equal((await s.admin.get('/api/settings')).penomoran.format, '{urut}/{klasifikasi}/{unit}/{tahun}');
  const out = await s.tu.call('POST', '/api/letters-out', form({ nomor_mode: 'otomatis', kode_klasifikasi: 'PK.00.00', perihal: '[UJI] Pola', tujuan: 'K', tgl_surat: '2026-10-17' }));
  assert.match(out.nomor_surat, /^\d{4}\/PK\.00\.00\/Sudin-JP2\/2026$/);
  await s.admin.put('/api/settings/penomoran', { format: '{klasifikasi}/{urut}/{unit}/{bulan_romawi}/{tahun}', kode_default: '421', digits: 3 });
});

test('arsip: berkas, isi berkas dengan kategori surat, impor, ekspor, dan tabel surat bertimestamp', async () => {
  const masuk = await s.tu.call('POST', '/api/letters-in', letterIn('BERKAS', { jenis: 'Nota Dinas' }));
  const keluar = await s.tu.call('POST', '/api/letters-out', form({ nomor_mode: 'manual', nomor_surat: 'BRK/1/2026', perihal: '[UJI] Keluar berkas', tujuan: 'K', tgl_surat: '2026-10-17' }));
  await expectStatus(s.andi.post('/api/arsip/berkas', { nomor: '1', judul: 'x', tahun: 2026 }), 403);
  const b = await s.tu.post('/api/arsip/berkas', { nomor: '001', judul: 'Berkas Uji', tahun: 2026, kode_klasifikasi: 'pk.00.00', lokasi: 'Lemari A' });
  await expectStatus(s.penaklik.post('/api/arsip/berkas', { nomor: '001', judul: 'Ganda', tahun: 2026 }), 400);
  const added = await s.tu.post(`/api/arsip/berkas/${b.id}/isi`, { items: [{ arah: 'masuk', id: masuk.id }, { arah: 'keluar', id: keluar.id }] });
  assert.equal(added.ditambah, 2);
  assert.equal((await s.tu.post(`/api/arsip/berkas/${b.id}/isi`, { items: [{ arah: 'masuk', id: masuk.id }] })).dilewati, 1);
  const found = await s.tu.get(`/api/arsip/berkas/${b.id}/isi?q=BERKAS`);
  assert.ok(found.items.some((x: any) => x.arah === 'masuk' && x.sudah));
  // Tanpa kata kunci daftar tetap terisi dan berhalaman; surat yang belum ada di berkas lebih dulu.
  const semua = await s.tu.get(`/api/arsip/berkas/${b.id}/isi?pageSize=1&page=1`);
  assert.equal(semua.items.length, 1);
  assert.ok(semua.total >= 2 && semua.pageSize === 1);
  await expectStatus(s.tu.get(`/api/arsip/berkas/${b.id}/isi?q=x`), 400);
  const d = await s.pimpinan.get(`/api/arsip/berkas/${b.id}`);
  assert.equal(d.berkas.jumlah_isi, 2);
  assert.deepEqual(d.isi.map((x: any) => x.arah), ['masuk', 'keluar']);
  assert.equal(d.berkas.kode_klasifikasi, 'PK.00.00');
  // Pelaksana hanya melihat isi yang boleh dilihatnya.
  assert.equal((await s.andi.get(`/api/arsip/berkas/${b.id}`)).isi.length, 0);
  // Tabel surat: masuk dan keluar bersama, dengan timestamp.
  const all = await s.tu.get('/api/arsip/cari?q=BERKAS');
  assert.deepEqual(all.items.map((x: any) => x.arah).sort(), ['keluar', 'masuk']);
  assert.ok(all.items.every((x: any) => x.dibuat && x.jenis));
  // Ekspor
  const csv = await s.tu.call('GET', '/api/arsip/cari?format=csv&q=BERKAS', undefined, { raw: true });
  const text = await csv.text();
  assert.match(text, /Timestamp,Kategori,No\. agenda,Nomor surat,Jenis surat,Tanggal surat,Perihal/);
  assert.match(text, /BRK\/1\/2026/);
  const isiCsv = await (await s.tu.call('GET', `/api/arsip/berkas/${b.id}?format=csv`, undefined, { raw: true })).text();
  assert.match(isiCsv, /Kategori surat,Jenis surat/);
  assert.match(isiCsv, /Surat masuk,Nota Dinas/);
  assert.match(isiCsv, /Surat keluar/);
  assert.match(await (await s.tu.call('GET', '/api/arsip/berkas?format=csv', undefined, { raw: true })).text(), /Berkas Uji/);
  const all2 = await (await s.tu.call('GET', '/api/arsip/berkas/isi?format=csv', undefined, { raw: true })).text();
  assert.match(all2, /Berkas Uji/);
  // Impor daftar berkas (ada yang baru, ada yang diperbarui) dan isi berkas.
  const imp = await s.tu.call('POST', '/api/arsip/berkas/impor', await xlsx([['Nomor berkas', 'Judul', 'Tahun', 'Klasifikasi', 'Lokasi simpan'], ['001', 'Berkas Uji (diperbarui)', '2026', 'PK.00.00', 'Lemari B'], ['002', 'Berkas Kedua', '2026', '', 'Lemari C'], ['', 'Tanpa nomor', '2026', '', '']]));
  assert.equal(imp.ok, 2); assert.equal(imp.gagal, 1);
  assert.equal((await s.tu.get(`/api/arsip/berkas/${b.id}`)).berkas.judul, 'Berkas Uji (diperbarui)');
  const b2 = (await s.tu.get('/api/arsip/berkas?q=Kedua')).items[0];
  const impIsi = await s.tu.call('POST', '/api/arsip/berkas/impor-isi', await xlsx([
    ['Nomor berkas', 'Tahun', 'Kategori', 'No. agenda', 'Nomor surat', 'Keterangan'],
    ['002', '2026', 'Surat masuk', masuk.no_agenda, '', 'Asli'],
    ['002', '2026', '', '', 'BRK/1/2026', ''],
    ['002', '2026', '', '', 'TIDAK/ADA', ''],
    ['999', '2026', '', masuk.no_agenda, '', ''],
    ['002', '2026', 'Surat masuk', masuk.no_agenda, '', 'Ganda'],
  ]));
  assert.equal(impIsi.ok, 2); assert.equal(impIsi.gagal, 3);
  assert.equal((await s.tu.get(`/api/arsip/berkas/${b2.id}`)).isi.length, 2);
  // Surat di tempat sampah tidak ikut tampil di isi berkas.
  await s.admin.call('DELETE', `/api/letters-out/${keluar.id}`);
  assert.equal((await s.tu.get(`/api/arsip/berkas/${b.id}`)).isi.length, 1);
  assert.equal((await s.tu.get(`/api/arsip/berkas/${b.id}`)).berkas.jumlah_isi, 1);
  // Keluarkan surat dan hapus berkas; suratnya tetap ada.
  const isi = (await s.tu.get(`/api/arsip/berkas/${b.id}`)).isi[0];
  await s.tu.call('DELETE', `/api/arsip/berkas/${b.id}/isi/${isi.id}`);
  assert.equal((await s.tu.get(`/api/arsip/berkas/${b.id}`)).isi.length, 0);
  await s.tu.call('DELETE', `/api/arsip/berkas/${b2.id}`);
  assert.equal((await s.tu.get(`/api/letters-in/${masuk.id}`)).letter.id, masuk.id);
  assert.equal((await s.tu.post('/api/arsip/berkas/bulk/aktif', { ids: [b.id], aktif: false })).ok, 1);
  assert.equal((await s.tu.get('/api/arsip/berkas?aktif=1&q=Uji')).total, 0);
});

test('seksi dapat melanjutkan alur lengkap lewat demo, dan penaklik melihat antrian tinjauan', async () => {
  const li = await s.tu.call('POST', '/api/letters-in', letterIn('ANTRIAN'));
  await s.tu.post(`/api/letters-in/${li.id}/teruskan`);
  const dash = await s.penaklik.get('/api/dashboard');
  assert.ok(dash.antrian_tinjau.some((x: any) => x.arah === 'masuk' && x.id === li.id));
  assert.ok(dash.counts.menunggu_tinjauan >= 1);
  const list = await s.penaklik.get('/api/letters-in?antrian=tinjau');
  assert.ok(list.items.some((x: any) => x.id === li.id));
  // Pemantau tidak melihat surat keluar yang belum selesai.
  assert.equal((await s.viewer.get('/api/letters-out?q=Hapus')).total, 0);
});

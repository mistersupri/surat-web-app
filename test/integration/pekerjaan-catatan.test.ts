/* eslint-disable @typescript-eslint/no-explicit-any */
import { afterAll, beforeAll, test } from 'vitest';
import assert from 'node:assert/strict';
import * as demoModule from '../../scripts/demo.mjs';
import { startServer, type TestServer } from './support/server';

/** Antrean tindakan Pekerjaan Saya, unit dengan pengguna nonaktif, catatan kegiatan, klasifikasi dari nomor, dan pratinjau halaman. */
const demo: any = demoModule;
const S: any = demo.Session;
let srv: TestServer; let url: string;
let s: Record<string, any>;

const expectStatus = async (p: Promise<unknown>, status: number) => assert.rejects(p, (e: any) => { assert.equal(e.status, status, e.message); return true; });
const form = (obj: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(obj)) f.append(k, v); return f; };
const letterIn = (n: string, extra: Record<string, string> = {}) => form({ no_surat: `AA/${n}`, tgl_surat: '2026-10-01', tgl_diterima: '2026-10-08', asal: `Pengirim ${n}`, perihal: `[UJI] ${n}`, ...extra });

beforeAll(async () => {
  srv = await startServer('surat_test7');
  url = srv.url;
  s = Object.fromEntries(await Promise.all(['admin', 'tu', 'penaklik', 'pimpinan', 'sekretaris', 'kasi.data', 'andi', 'viewer'].map((n) => new S(url, n).login().then((x: any) => [n, x]))));
});
afterAll(async () => { await srv?.stop(); });

test('pekerjaan saya: tiap peran melihat surat yang menunggu tindakannya beserta tindakan yang boleh dilakukan', async () => {
  const li = await s.tu.call('POST', '/api/letters-in', letterIn('ANTREAN'));
  const aksiOf = async (who: string, arah: string, id: number) => (await s[who].get('/api/dashboard/tindakan')).find((x: any) => x.arah === arah && x.id === id)?.aksi;
  // Baru dicatat: hanya TU (izin mencatat surat masuk) yang dapat mengajukannya.
  assert.deepEqual(await aksiOf('tu', 'masuk', li.id), ['Ajukan untuk ditinjau']);
  assert.equal(await aksiOf('penaklik', 'masuk', li.id), undefined);
  assert.equal(await aksiOf('andi', 'masuk', li.id), undefined);
  await s.tu.post(`/api/letters-in/${li.id}/teruskan`);
  assert.equal(await aksiOf('tu', 'masuk', li.id), undefined);
  assert.deepEqual(await aksiOf('penaklik', 'masuk', li.id), ['Tinjau']);
  await s.penaklik.post(`/api/letters-in/${li.id}/tinjau`, { aksi: 'setuju' });
  // Menunggu disposisi: yang berhak menyerahkan surat disposisi (TU, penaklik) dan memutuskan (pimpinan) melihatnya.
  assert.deepEqual(await aksiOf('pimpinan', 'masuk', li.id), ['Disposisikan']);
  assert.deepEqual(await aksiOf('penaklik', 'masuk', li.id), ['Disposisikan']);
  assert.equal(await aksiOf('andi', 'masuk', li.id), undefined);
  assert.equal(await aksiOf('viewer', 'masuk', li.id), undefined);

  // Surat keluar: penaklik memeriksa, lalu pejabat memaraf, lalu sekretaris mengunggah hasil tanda tangan.
  const f = form({ nomor_mode: 'manual', nomor_surat: '0001/PK.00.00', tgl_surat: '2026-10-09', jenis: 'Surat Dinas', sifat: 'Biasa', perihal: '[UJI] keluar antrean', tujuan: 'Kepala Sekolah' });
  f.append('files', new Blob(['%PDF-1.4 x']), 'draf.pdf');
  const lo = await s['kasi.data'].call('POST', '/api/letters-out', f);
  assert.deepEqual(await aksiOf('penaklik', 'keluar', lo.id), ['Periksa']);
  assert.equal(await aksiOf('sekretaris', 'keluar', lo.id), undefined);
  await s.penaklik.post(`/api/letters-out/${lo.id}/periksa`, { aksi: 'setuju' });
  assert.deepEqual(await aksiOf('pimpinan', 'keluar', lo.id), ['Paraf']);
  assert.deepEqual(await aksiOf('kasi.data', 'keluar', lo.id), ['Paraf']);
  assert.equal(await aksiOf('penaklik', 'keluar', lo.id), undefined);
});

test('unit kerja: pengguna nonaktif tidak menghalangi hapus, pengguna aktif menghalangi', async () => {
  const unit = await s.admin.post('/api/units', { nama: 'Seksi Nonaktif Uji', kode: 'SNU' });
  const nu = await s.admin.post('/api/users', { username: 'nonaktif.uji', nama: 'Nonaktif Uji', roles: ['pelaksana'], unit_id: unit.id, password: 'RahasiaUji123' });
  const e = await s.admin.call('DELETE', `/api/units/${unit.id}`).catch((x: any) => x);
  assert.equal(e.status, 409);
  assert.match(e.message, /1 pengguna aktif/);
  await s.admin.post('/api/users/bulk/aktif', { ids: [nu.id], aktif: false });
  const list = (await s.admin.get('/api/units')).find((u: any) => u.id === unit.id);
  assert.equal(list.jumlah_pengguna, 0);
  assert.equal(list.jumlah_nonaktif, 1);
  await s.admin.call('DELETE', `/api/units/${unit.id}`);
  assert.ok(!(await s.admin.get('/api/units')).some((u: any) => u.id === unit.id));
  // Akun nonaktif tetap ada, hanya lepas dari unit.
  const row = (await srv.pool.query('SELECT unit_id, aktif FROM users WHERE id=$1', [nu.id])).rows[0];
  assert.equal(row.unit_id, null);
  assert.equal(row.aktif, false);
});

test('catatan kegiatan: disaring menurut pelaku, kelompok, dan tanggal; dapat diekspor; hanya yang berizin', async () => {
  await expectStatus(s.tu.get('/api/audit'), 403);
  const all = await s.pimpinan.get('/api/audit?limit=200');
  assert.ok(all.total > 0);
  const admin = (await s.admin.get('/api/users/options')).find((x: any) => x.username === 'admin');
  const byUser = await s.pimpinan.get(`/api/audit?user=${admin.id}&limit=200`);
  assert.ok(byUser.items.length > 0 && byUser.items.every((x: any) => x.user_nama === 'Admin Sistem'));
  const pengguna = await s.pimpinan.get('/api/audit?kelompok=pengguna&limit=200');
  assert.ok(pengguna.items.length > 0 && pengguna.items.every((x: any) => /^(USER|PERAN|UNIT)_/.test(x.aksi)));
  const akses = await s.pimpinan.get('/api/audit?kelompok=akses&limit=200');
  assert.ok(akses.items.every((x: any) => /^(LOGIN|LOGOUT|UBAH_PASSWORD|FILE_DIBUKA)/.test(x.aksi)));
  assert.equal((await s.pimpinan.get('/api/audit?dari=2999-01-01')).total, 0);
  assert.ok((await s.pimpinan.get('/api/audit?dari=2000-01-01&sampai=2999-01-01')).total >= all.total);
  await expectStatus(s.pimpinan.get('/api/audit?kelompok=ngawur'), 400);
  await expectStatus(s.pimpinan.get('/api/audit?dari=bukan-tanggal'), 400);
  const csv = await s.pimpinan.call('GET', '/api/audit?format=csv&kelompok=pengguna', undefined, { raw: true });
  assert.equal(csv.status, 200);
  const text = await csv.text();
  assert.match(text, /Waktu/);
  assert.match(text, /Menambah pengguna|Mengubah/);
  await expectStatus(s.tu.call('GET', '/api/audit?format=csv', undefined, { raw: false }), 403);
});

test('surat masuk: klasifikasi diambil dari nomor surat, bukan diisi', async () => {
  await s.admin.post('/api/klasifikasi', { kode: 'HM.03.04', nama: 'Hubungan dengan perguruan tinggi' });
  const a = await s.tu.call('POST', '/api/letters-in', letterIn('NOMOR', { no_surat: '0779/HM.03.04/2026' }));
  assert.equal((await s.tu.get(`/api/letters-in/${a.id}`)).letter.kode_klasifikasi, 'HM.03.04');
  const b = await s.tu.call('POST', '/api/letters-in', letterIn('TANPA', { no_surat: '12/ABC/2026' }));
  assert.equal((await s.tu.get(`/api/letters-in/${b.id}`)).letter.kode_klasifikasi, null);
  // Mengubah nomor mengubah klasifikasinya juga.
  const d = (await s.tu.get(`/api/letters-in/${b.id}`)).letter;
  await s.tu.call('PUT', `/api/letters-in/${b.id}`, form({ no_surat: '55/HM.03.04/2026', tgl_surat: d.tgl_surat, asal: d.asal, perihal: d.perihal, sifat: d.sifat, prioritas: d.prioritas, jenis: d.jenis }));
  assert.equal((await s.tu.get(`/api/letters-in/${b.id}`)).letter.kode_klasifikasi, 'HM.03.04');
});

test('pratinjau surat: halaman hasil render tersedia bersama HTML cadangan', async () => {
  const tpl = (await s.admin.get('/api/templates')).find((t: any) => t.aktif) || (await s.admin.get('/api/templates'))[0];
  const detail = await s.admin.get(`/api/templates/${tpl.id}`);
  const v = detail.versions.find((x: any) => x.aktif) || detail.versions[0];
  const contoh = await s.admin.get(`/api/templates/${tpl.id}/versi/${v.id}/pratinjau`);
  assert.ok(contoh.html && contoh.html.length > 10);
  assert.ok(Array.isArray(contoh.halaman) && contoh.halaman.length >= 1, 'LibreOffice tersedia, halaman dirender');
  assert.match(contoh.halaman[0], /^data:image\/jpeg;base64,/);
});

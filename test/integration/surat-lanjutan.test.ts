/* eslint-disable @typescript-eslint/no-explicit-any */
import { afterAll, beforeAll, test } from 'vitest';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import * as demoModule from '../../scripts/demo.mjs';
import { startServer, type TestServer } from './support/server';

/** QR tanpa login, instansi dan unit kerja, klasifikasi arsip, jenis surat masuk, filter arsip, dan template kantor. */
const demo: any = demoModule;
const S: any = demo.Session;
let srv: TestServer; let url: string;
let tu: any; let admin: any; let kasi: any; let viewer: any;

const expectStatus = async (p: Promise<unknown>, status: number) => assert.rejects(p, (e: any) => { assert.equal(e.status, status, e.message); return true; });
const form = (obj: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(obj)) f.append(k, v); return f; };
const letterIn = (n: string, extra: Record<string, string> = {}) => form({ no_surat: `X/${n}`, tgl_surat: '2026-10-01', tgl_diterima: '2026-10-08', asal: `Pengirim ${n}`, perihal: `[UJI] ${n}`, ...extra });

beforeAll(async () => {
  srv = await startServer('surat_test5');
  url = srv.url;
  [tu, admin, kasi, viewer] = await Promise.all(['tu', 'admin', 'kasi.data', 'viewer'].map((n) => new S(url, n).login()));
});

afterAll(async () => { await srv?.stop(); });

test('QR lembar disposisi: pengunjung tanpa akun diarahkan ke halaman lacak, pegawai ke suratnya', async () => {
  const li = await tu.call('POST', '/api/letters-in', letterIn('QR'));
  const { url: qr } = await tu.get(`/api/letters-in/${li.id}/qr`);
  const path = new URL(qr).pathname;
  assert.match(path, /^\/s\//);
  const anon = await fetch(`${url}${path}`, { redirect: 'manual' });
  assert.equal(anon.status, 307);
  assert.match(anon.headers.get('location') || '', /\/lacak\/[A-Z0-9]{20}$/);
  const staff = await fetch(`${url}${path}`, { redirect: 'manual', headers: { Cookie: tu.cookie } });
  assert.match(staff.headers.get('location') || '', new RegExp(`/surat-masuk/${li.id}$`));
  // Surat rahasia: pelacakan mati, pengunjung hanya diberi tahu suratnya tercatat (tanpa diminta masuk).
  const secret = await tu.call('POST', '/api/letters-in', letterIn('QR-R', { sifat: 'Rahasia' }));
  const sq = new URL((await tu.get(`/api/letters-in/${secret.id}/qr`)).url).pathname;
  const page = await fetch(`${url}${sq}`, { redirect: 'manual' });
  assert.equal(page.status, 200);
  assert.match(await page.text(), /tercatat di kantor kami/);
  const unknown = await fetch(`${url}/s/tidakada`, { redirect: 'manual' });
  assert.equal(unknown.status, 200);
  assert.match(await unknown.text(), /tidak dikenal/);
});

test('unit kerja bagian dari instansi; pengguna dan disposisi hanya ke unit kantor sendiri', async () => {
  const inst = await tu.post('/api/instansi', { nama: 'Dinas Pendidikan Provinsi Uji' });
  const unit = await tu.post('/api/units', { nama: 'Bidang SMP', instansi_id: inst.id });
  await expectStatus(tu.post('/api/units', { nama: 'Bidang SMP', instansi_id: inst.id }), 400);
  // Unit kantor sendiri tetap dikelola admin.
  await expectStatus(tu.post('/api/units', { nama: 'Seksi Baru' }), 403);
  const opts = await kasi.get('/api/instansi/options');
  const own = opts.find((x: any) => x.milik_sendiri);
  assert.ok(own, 'instansi kantor sendiri dibuat otomatis');
  assert.ok(own.units.length > 0, 'unit lama menjadi unit kantor sendiri');
  assert.deepEqual(opts.find((x: any) => x.id === inst.id).units, ['Bidang SMP']);
  const units = await admin.get(`/api/units?instansi=${inst.id}`);
  assert.equal(units.length, 1);
  assert.equal(units[0].internal, false);
  await expectStatus(admin.post('/api/users', { username: 'luar.uji', nama: 'Luar', role: 'pelaksana', unit_id: unit.id, password: 'RahasiaUji123' }), 400);
  // Impor unit: kolom Instansi; instansi yang belum ada dibuat.
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Data');
  ws.addRow(['Instansi', 'Nama', 'Kode']);
  ws.addRow(['Sekolah Uji Impor', 'Tata Usaha Sekolah', '']);
  const f = new FormData();
  f.append('file', new Blob([new Uint8Array(Buffer.from(await wb.xlsx.writeBuffer()))]), 'unit.xlsx');
  const r = await admin.call('POST', '/api/units/impor', f);
  assert.equal(r.ok, 1);
  assert.ok((await kasi.get('/api/instansi/options')).some((x: any) => x.nama === 'Sekolah Uji Impor' && x.units.includes('Tata Usaha Sekolah')));
});

test('klasifikasi arsip: kelola, impor, dan terisi sendiri dari nomor surat keluar', async () => {
  await tu.post('/api/klasifikasi', { kode: 'pk.00.00', nama: 'Perencanaan' });
  await expectStatus(tu.post('/api/klasifikasi', { kode: 'PK.00.00', nama: 'Ganda' }), 400);
  await expectStatus(tu.post('/api/klasifikasi', { kode: 'PK 00;00', nama: 'Rusak' }), 400);
  await expectStatus(kasi.post('/api/klasifikasi', { kode: 'HM.03.04', nama: 'Hubungan masyarakat' }), 403);
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Data');
  ws.addRow(['Kode', 'Nama', 'Keterangan']);
  ws.addRow(['HM.03.04', 'Kerja sama magang', '']);
  ws.addRow(['PK.00.00', 'Perencanaan kegiatan', 'Nama diperbarui']);
  const f = new FormData();
  f.append('file', new Blob([new Uint8Array(Buffer.from(await wb.xlsx.writeBuffer()))]), 'k.xlsx');
  const r = await tu.call('POST', '/api/klasifikasi/impor', f);
  assert.equal(r.ok, 2);
  const opts = await kasi.get('/api/klasifikasi/options');
  assert.deepEqual(opts.map((x: any) => x.kode), ['HM.03.04', 'PK.00.00']);
  assert.equal(opts[1].nama, 'Perencanaan kegiatan');
  const out = await kasi.call('POST', '/api/letters-out', form({
    nomor_mode: 'manual', nomor_surat: 'e-0779/PK.00.00', perihal: '[UJI] Susunan panitia', tujuan: 'Terlampir',
    instansi: 'Dinas Pendidikan Provinsi Uji', unit_kerja: 'Bidang SMP', tgl_surat: '2026-10-16', jenis: 'Surat Tugas',
  }));
  const d = await kasi.get(`/api/letters-out/${out.id}`);
  assert.equal(d.letter.kode_klasifikasi, 'PK.00.00');
  assert.equal(d.letter.unit_kerja, 'Bidang SMP');
  assert.equal((await kasi.get('/api/letters-out?klasifikasi=pk.00.00')).total, 1);
  // Nomor otomatis memakai kode klasifikasi yang dipilih.
  const auto = await kasi.call('POST', '/api/letters-out', form({ nomor_mode: 'otomatis', kode_klasifikasi: 'HM.03.04', perihal: '[UJI] Balasan PKL', tujuan: 'Kepala Sekolah', tgl_surat: '2026-10-17' }));
  assert.match(auto.nomor_surat, /^HM\.03\.04\//);
  assert.equal(await tu.get('/api/klasifikasi').then((x: any) => x.items.find((k: any) => k.kode === 'PK.00.00').jumlah_surat), 1);
});

test('surat masuk: jenis, unit kerja pengirim, dan klasifikasi disimpan, diubah, dan disaring', async () => {
  const li = await tu.call('POST', '/api/letters-in', letterIn('JENIS', { jenis: 'nota dinas', instansi: 'Dinas Pendidikan Provinsi Uji', unit_kerja: 'Bidang SMP', kode_klasifikasi: 'hm.03.04' }));
  const d = await tu.get(`/api/letters-in/${li.id}`);
  assert.equal(d.letter.jenis, 'Nota Dinas');
  assert.equal(d.letter.unit_kerja, 'Bidang SMP');
  assert.equal(d.letter.kode_klasifikasi, 'HM.03.04');
  await tu.put(`/api/letters-in/${li.id}`, { ...d.letter, jenis: 'Surat Tugas' });
  assert.equal((await tu.get(`/api/letters-in/${li.id}`)).letter.jenis, 'Surat Tugas');
  const list = await tu.get('/api/letters-in?jenis=Surat%20Tugas');
  assert.ok(list.items.some((x: any) => x.id === li.id && x.unit_kerja === 'Bidang SMP'));
  assert.equal((await tu.get('/api/letters-in?klasifikasi=HM.03.04')).total, 1);
});

test('arsip: saring surat masuk dan keluar sekaligus menurut arah, klasifikasi, jenis, bulan, dan instansi', async () => {
  const all = await tu.get('/api/arsip/cari?klasifikasi=HM.03.04');
  assert.deepEqual(all.items.map((x: any) => x.arah).sort(), ['keluar', 'masuk']);
  const keluar = await tu.get('/api/arsip/cari?arah=keluar&jenis=Surat%20Tugas');
  assert.ok(keluar.items.length >= 1 && keluar.items.every((x: any) => x.arah === 'keluar' && x.jenis === 'Surat Tugas'));
  const masuk = await tu.get('/api/arsip/cari?arah=masuk&tahun=2026&bulan=10&instansi=provinsi%20uji');
  assert.ok(masuk.items.length >= 1 && masuk.items.every((x: any) => x.arah === 'masuk'));
  assert.equal((await tu.get('/api/arsip/cari?tahun=2025')).total, 0);
  // Pemantau: surat keluar yang belum dikirim tidak terlihat.
  assert.equal((await viewer.get('/api/arsip/cari?arah=keluar')).total, 0);
});

test('template kantor: tabel siswa berulang, nomor urut/klasifikasi, dan halaman lampiran', async () => {
  const tpls = await kasi.get('/api/templates');
  const pkl = await kasi.get(`/api/templates/${tpls.find((t: any) => t.kode === 'sudin-balasan-pkl').id}`);
  const v = pkl.versions.find((x: any) => x.aktif);
  const table = v.fields.find((f: any) => f.type === 'table');
  assert.deepEqual(table.columns.map((c: any) => c.name), ['no', 'nama_siswa', 'nisn', 'jurusan', 'no_hp']);
  const r = await kasi.post('/api/buat-surat/pratinjau', {
    template_version_id: v.id, perihal: 'Tanggapan PKL', tujuan: 'Kepala Satuan Pendidikan', instansi: 'SMK Uji', tgl_surat: '2026-10-14', nomor_urut: '45',
    fields: { nama_sekolah: 'SMK Uji', tabel_1: JSON.stringify([{ nama_siswa: 'Andi Uji', nisn: '0011', jurusan: 'TKJ', no_hp: '0812' }, { nama_siswa: 'Budi Uji', nisn: '0012' }]) },
  });
  assert.match(r.html, /045\/HM\.03\.04/);
  assert.match(r.html, /Andi Uji/);
  assert.match(r.html, /Budi Uji/);
  const dinas = await kasi.get(`/api/templates/${tpls.find((t: any) => t.kode === 'sudin-surat-dinas').id}`);
  const dv = dinas.versions.find((x: any) => x.aktif);
  const d = await kasi.post('/api/buat-surat/pratinjau', {
    template_version_id: dv.id, perihal: 'Susunan panitia', tujuan: 'Kepala Sekolah', tgl_surat: '2026-10-16', nomor_urut: 'e-0779', kode_klasifikasi: 'PK.00.00',
    fields: { isi_surat: '<p>Bersama ini.</p>' }, lampiran_judul: 'Daftar susunan panitia', lampiran_isi: '<table><tbody><tr><th><p>Nama</p></th></tr><tr><td><p>Nahdiana Uji</p></td></tr></tbody></table>',
  });
  // {{nomor_surat}}/{{nomor_klasifikasi}} di template: kode tidak tertulis dua kali.
  assert.match(d.html, /e-0779\/PK\.00\.00/);
  assert.doesNotMatch(d.html, /PK\.00\.00\/PK\.00\.00/);
  assert.equal(d.nomor, 'PK.00.00/e-0779/Sudin-JP2/X/2026');
  assert.match(d.html, /DAFTAR SUSUNAN PANITIA/);
  assert.match(d.html, /Nahdiana Uji/);
});

test('OCR surat keluar: hanya untuk yang boleh mencatat surat keluar', async () => {
  const f = new FormData();
  f.append('foto', new Blob([new Uint8Array(Buffer.from('bukan gambar'))]), 'x.txt');
  await expectStatus(viewer.call('POST', '/api/ocr/surat-keluar', f), 403);
  await expectStatus(kasi.call('POST', '/api/ocr/surat-keluar', f), 400);
});

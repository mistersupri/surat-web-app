/* eslint-disable @typescript-eslint/no-explicit-any */
import { afterAll, beforeAll, test } from 'vitest';
import assert from 'node:assert/strict';
import * as demoModule from '../../scripts/demo.mjs';
import { startServer, type TestServer } from './support/server';

const demo: any = demoModule;
const S: any = demo.Session;
let srv: TestServer; let url: string;
let tu: any; let pm: any; let kasi: any; let andi: any; let penaklik: any;


const letterForm = (n: number | string, extra: Record<string, string> = {}) => {
  const f = new FormData();
  for (const [k, v] of Object.entries({ no_surat: `T/${n}`, tgl_surat: '2026-10-01', tgl_diterima: '2026-10-08', asal: `Pengirim ${n}`, perihal: `[CONTOH] Surat uji ${n}`, ...extra })) f.append(k, v);
  return f;
};
const expectStatus = async (p: Promise<unknown>, status: number) => assert.rejects(p, (e: any) => { assert.equal(e.status, status, e.message); return true; });

beforeAll(async () => {
  srv = await startServer('surat_test2', { TRUST_PROXY: 'true' });
  url = srv.url;
  [tu, pm, kasi, andi, penaklik] = await Promise.all(['tu', 'pimpinan', 'kasi.data', 'andi', 'penaklik'].map((n) => new S(url, n).login()));
});

afterAll(async () => {
  await srv?.stop();
  await (await import('@/server/infrastructure/ocr/tesseract')).stopOcr();
});

test('daftar: halaman, urutan, dan saringan dihitung di server', async () => {
  for (let i = 1; i <= 25; i++) await tu.call('POST', '/api/letters-in', letterForm(i, { sifat: i % 5 === 0 ? 'Penting' : 'Biasa' }));
  const p1 = await tu.get('/api/letters-in?pageSize=10&page=1');
  assert.equal(p1.items.length, 10);
  assert.equal(p1.total, 25);
  const p3 = await tu.get('/api/letters-in?pageSize=10&page=3');
  assert.equal(p3.items.length, 5);
  assert.equal(new Set([...p1.items, ...p3.items].map((x) => x.id)).size, 15);
  const asc = await tu.get('/api/letters-in?pageSize=5&sort=agenda&dir=asc');
  assert.ok(asc.items[0].id < asc.items[4].id);
  const penting = await tu.get('/api/letters-in?sifat=Penting&pageSize=100');
  assert.equal(penting.total, 5);
  const cari = await tu.get('/api/letters-in?q=Surat%20uji%2012');
  assert.equal(cari.total, 1);
  const ids = await tu.get('/api/letters-in/ids?sifat=Penting');
  assert.equal(ids.ids.length, 5);
  // urutan tidak boleh menerima ekspresi sembarang
  const injected = await tu.get('/api/letters-in?sort=id;DROP%20TABLE%20letters_in');
  assert.equal(injected.total, 25);
  const csv = await tu.call('GET', '/api/letters-in?format=csv', undefined, { raw: true });
  assert.match(await csv.text(), /No\. Agenda/);
});

test('aksi massal: sebagian berhasil, yang gagal dilaporkan, tidak ada yang rusak', async () => {
  const all = (await tu.get('/api/letters-in/ids')).ids;
  const first = all.slice(0, 6);
  // satu surat diteruskan lebih dulu agar menjadi "gagal" pada aksi massal
  await tu.post(`/api/letters-in/${first[0]}/teruskan`);
  const r = await tu.post('/api/letters-in/bulk/teruskan', { ids: first });
  assert.equal(r.ok, 5);
  assert.equal(r.gagal, 1);
  assert.equal(r.results.find((x) => x.id === first[0]).ok, false);
  const d = await tu.get(`/api/letters-in/${first[3]}`);
  assert.equal(d.letter.status, 'MENUNGGU_TINJAUAN');
  await expectStatus(andi.post('/api/letters-in/bulk/teruskan', { ids: first }), 403);
  await expectStatus(tu.post('/api/letters-in/bulk/teruskan', { ids: [] }), 400);
  await expectStatus(tu.post('/api/letters-in/bulk/teruskan', { ids: Array.from({ length: 201 }, (_, i) => i + 1) }), 400);
});

test('disposisi massal oleh pimpinan, lalu terima massal oleh pejabat', async () => {
  const ids = (await pm.get('/api/letters-in/ids?status=MENUNGGU_TINJAUAN')).ids.slice(0, 4);
  assert.equal(ids.length, 4);
  // Disposisi baru dapat dibuat setelah penaklik menyetujui dan surat disposisi diunggah.
  for (const id of ids) {
    await penaklik.post(`/api/letters-in/${id}/tinjau`, { aksi: 'setuju' });
    const f = new FormData(); f.append('kategori', 'DISPOSISI'); f.append('files', new Blob(['%PDF-1.4 d']), 'd.pdf');
    await tu.call('POST', `/api/letters-in/${id}/lampiran`, f);
  }
  const unit = (await tu.get('/api/units')).find((u) => u.kode === 'DATA').id;
  const tomorrow = new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10);
  await expectStatus(tu.post('/api/letters-in/bulk/disposisi', { ids, to_unit_ids: [unit], tindakan: ['Untuk diketahui'], instruksi: 'x', deadline: tomorrow }), 403);
  const r = await pm.post('/api/letters-in/bulk/disposisi', { ids, to_unit_ids: [unit], tindakan: ['Untuk ditindaklanjuti'], instruksi: 'Mohon ditindaklanjuti', deadline: tomorrow });
  assert.equal(r.ok, 4);
  const mine = await kasi.get('/api/dispositions?scope=saya&status=BARU&pageSize=50');
  assert.equal(mine.total, 4);
  const t = await kasi.post('/api/dispositions/bulk/terima', { ids: mine.items.map((x) => x.id) });
  assert.equal(t.ok, 4);
  assert.equal((await kasi.get('/api/dispositions?scope=saya&status=BARU')).total, 0);
});

test('tugas massal: buat, ubah tenggat, selesai; pelaksana tidak boleh ubah tenggat orang lain', async () => {
  const letters = (await kasi.get('/api/letters-in?pageSize=100')).items.slice(0, 3);
  const users = await kasi.get('/api/users/options');
  const andiId = users.find((u) => u.username === 'andi').id;
  const tasks = [];
  for (const l of letters) tasks.push(await kasi.post(`/api/letters-in/${l.id}/tugas`, { judul: `Tugas ${l.id}`, pic_user_id: andiId, deadline: new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10) }));
  const ids = tasks.map((t) => t.id);
  const newDeadline = new Date(Date.now() + 9 * 86400000).toISOString().slice(0, 10);
  assert.equal((await kasi.post('/api/tasks/bulk/tenggat', { ids, deadline: newDeadline })).ok, 3);
  assert.equal((await andi.post('/api/tasks/bulk/tenggat', { ids, deadline: newDeadline })).gagal, 3);
  const page = await andi.get('/api/tasks?scope=saya&antrian=terbuka&sort=tenggat&dir=asc&pageSize=2');
  assert.equal(page.total, 3);
  assert.equal(page.items.length, 2);
  assert.equal((await andi.post('/api/tasks/bulk/status', { ids, status: 'SELESAI' })).ok, 3);
  assert.equal((await andi.get('/api/tasks?scope=saya&status=SELESAI')).total, 3);
});

test('pelacakan publik: kode acak, isi terbatas, rate limit, nonaktif, buat ulang', async () => {
  const l = await tu.call('POST', '/api/letters-in', letterForm('LACAK', { perihal: '[CONTOH] Perihal rahasia internal' }));
  const info = await tu.get(`/api/letters-in/${l.id}/pelacakan`);
  assert.match(info.kode, /^[0-9A-HJKMNP-TV-Z]{4}(-[0-9A-HJKMNP-TV-Z]{4}){4}$/);
  const code = info.kode.replaceAll('-', '');
  const pub = await fetch(`${url}/api/public/lacak/${code}`);
  assert.equal(pub.status, 200);
  assert.equal(pub.headers.get('cache-control'), 'no-store');
  assert.match(pub.headers.get('x-robots-tag'), /noindex/);
  const body = await pub.json();
  const text = JSON.stringify(body);
  assert.ok(!text.includes('rahasia internal'), 'perihal bocor');
  assert.ok(!/Budi|Andi|Kepala Kantor|Petugas/.test(text), 'nama pegawai bocor');
  assert.equal(body.steps[0].done, true);
  assert.equal(body.steps.at(-1).done, false);
  // kode dengan tanda hubung, huruf kecil, dan salah baca O/0 tetap dikenali
  assert.equal((await fetch(`${url}/api/public/lacak/${info.kode.toLowerCase()}`)).status, 200);
  // kode salah dan tidak ada memberi jawaban sama
  const a = await fetch(`${url}/api/public/lacak/AAAAAAAAAAAAAAAAAAAA`);
  const b = await fetch(`${url}/api/public/lacak/xyz`);
  assert.equal(a.status, 404); assert.equal(b.status, 404);
  assert.equal((await a.json()).error, (await b.json()).error);
  // nonaktif lalu aktif; buat ulang mematikan kode lama
  assert.equal((await tu.post(`/api/letters-in/${l.id}/pelacakan`, { aksi: 'nonaktifkan' })).aktif, false);
  assert.equal((await fetch(`${url}/api/public/lacak/${code}`)).status, 404);
  await tu.post(`/api/letters-in/${l.id}/pelacakan`, { aksi: 'aktifkan' });
  const fresh = await tu.post(`/api/letters-in/${l.id}/pelacakan`, { aksi: 'buat_ulang' });
  assert.notEqual(fresh.kode.replaceAll('-', ''), code);
  assert.equal((await fetch(`${url}/api/public/lacak/${code}`)).status, 404);
  assert.equal((await fetch(`${url}/api/public/lacak/${fresh.kode}`)).status, 200);
  // hanya TU dan admin yang boleh mengubah; pelaksana tidak melihat surat ini sama sekali
  await expectStatus(andi.get(`/api/letters-in/${l.id}/pelacakan`), 403);
  await expectStatus(pm.post(`/api/letters-in/${l.id}/pelacakan`, { aksi: 'nonaktifkan' }), 403);
  // surat rahasia: pelacakan mati secara bawaan
  const r = await tu.call('POST', '/api/letters-in', letterForm('RHS', { sifat: 'Rahasia' }));
  const ri = await tu.get(`/api/letters-in/${r.id}/pelacakan`);
  assert.equal(ri.aktif, false);
  assert.equal((await fetch(`${url}/api/public/lacak/${ri.kode}`)).status, 404);
  // pembatas laju: lebih dari 30 percobaan dalam 10 menit dari satu IP (dari proxy tepercaya) ditolak
  const lacak = (ip: string, extra: Record<string, string> = {}) => fetch(`${url}/api/public/lacak/BBBBBBBBBBBBBBBBBBBB`, { headers: { 'X-Real-IP': ip, ...extra } });
  const statuses: number[] = [];
  for (let i = 0; i < 31; i++) statuses.push((await lacak('203.0.113.7')).status);
  assert.deepEqual(statuses.slice(0, 30).filter((s) => s === 429), [], 'batas tercapai terlalu cepat');
  assert.equal(statuses[30], 429, 'rate limit tidak aktif');
  // IP lain tidak terdampak, dan entri X-Forwarded-For paling kiri (dapat dipalsukan) tidak dipakai
  assert.equal((await lacak('203.0.113.8')).status, 404);
  const spoof = await fetch(`${url}/api/public/lacak/BBBBBBBBBBBBBBBBBBBB`, { headers: { 'X-Forwarded-For': '198.51.100.1, 203.0.113.7' } });
  assert.equal(spoof.status, 429, 'X-Forwarded-For kiri tidak boleh menembus batas');
  // Nilai yang bukan alamat IP diabaikan (masuk ember bersama), tidak dicatat apa adanya
  assert.equal((await lacak('<script>')).status, 404);
});

test('OCR: hanya TU, hanya gambar atau PDF, dan hasil hanyalah usulan', async () => {
  const f = new FormData();
  f.append('foto', new Blob(['bukan gambar'], { type: 'image/jpeg' }), 'x.jpg');
  await expectStatus(tu.call('POST', '/api/ocr/surat-masuk', f), 400);
  const g = new FormData();
  g.append('foto', new Blob([Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0])], { type: 'image/jpeg' }), 'x.jpg');
  await expectStatus(andi.call('POST', '/api/ocr/surat-masuk', g), 403);
  await expectStatus(new S(url, 'anon').call('POST', '/api/ocr/surat-masuk', g), 401);
});

test('OCR: penguraian teks surat menjadi isian formulir', async () => {
  const { parseLetter } = await import('@/server/infrastructure/ocr/parse-letter');
  const L = (t, c = 95) => ({ text: t, conf: c });
  const r = parseLetter([
    L('PEMERINTAH KOTA ADMINISTRASI JAKARTA PUSAT'), L('SMPN 7 JAKARTA'), L('Jl. Cikini Raya No. 21, Jakarta Pusat'),
    L('Jakarta, 7 Agustus 2026'), L('Nomor : B-408/SMPN7/VII11/2026'), L('Sifat : Rahasia'), L('Lampiran : -'),
    L('Perihal : Undangan rapat koordinasi persiapan ujian sekolah'), L('Yth. Kepala Suku Dinas Pendidikan'), L('di'), L('Tempat'),
    L('Dengan hormat, sehubungan dengan program.'), L('Kepala Sekolah,'), L('Budi Santoso, S.Pd., M.M.'),
  ]);
  assert.equal(r.fields.no_surat.value, 'B-408/SMPN7/VIII/2026'); // VII11 diperbaiki menjadi VIII
  assert.equal(r.fields.tgl_surat.value, '2026-08-07');
  assert.equal(r.fields.sifat.value, 'Rahasia');
  assert.equal(r.fields.perihal.value, 'Undangan rapat koordinasi persiapan ujian sekolah');
  assert.equal(r.fields.instansi.value, 'SMPN 7 JAKARTA');
  assert.equal(r.fields.asal.value, 'Kepala Sekolah');
  assert.equal(r.fields.lampiran.value, '');
  assert.deepEqual(r.missing, []);
  const noisy = parseLetter([L('SDN 01'), L('Nomor : 4Z1/l23/SDN-O1/X/2O26', 70), L('Jakarta, 8 0ktober 2026', 60), L('Perihal: Permohonan data'), L('Yth. Kepala')]);
  assert.equal(noisy.fields.no_surat.value, '421/123/SDN-01/X/2026');
  assert.equal(noisy.fields.tgl_surat.value, '2026-10-08');
  assert.equal(noisy.fields.no_surat.conf, 70); // kepercayaan rendah diteruskan agar UI menandai isian
  assert.ok(noisy.missing.includes('asal'));
});

test('OCR mesin jarak jauh: keluaran Markdown model diubah menjadi isian, lalu jatuh ke Tesseract bila server mati', async () => {
  const http = await import('node:http');
  const { config } = await import('@/server/config');
  const { recognize } = await import('@/server/infrastructure/ocr/tesseract');
  let seen;
  const md = ['# PEMERINTAH KOTA', '## SDN MENTENG 01', 'Jl. Besuki No. 4, Menteng', '', 'Jakarta, 8 Oktober 2026', '',
    '| Nomor | : | 421/123/SDN-01/X/2026 |', '|---|---|---|', '| Sifat | : | Penting |', '| Perihal | : | **Permohonan data peserta didik** |', '', 'Yth. Kepala Suku Dinas', '', 'Kepala Sekolah,', 'Budi Santoso'].join('\n');
  const srv = http.createServer((req, res) => {
    let b = ''; req.on('data', (c) => { b += c; }); req.on('end', () => { seen = JSON.parse(b); res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify({ choices: [{ message: { content: md } }] })); });
  }).listen(0);
  const png = Buffer.from('89504e470d0a1a0a', 'hex');
  Object.assign(config.ocr, { engine: 'remote', url: `http://localhost:${(srv.address() as any).port}` });
  const r = await recognize(png);
  assert.equal(r.quality.engine, 'remote');
  assert.equal(r.fields.no_surat.value, '421/123/SDN-01/X/2026');
  assert.equal(r.fields.perihal.value, 'Permohonan data peserta didik');
  assert.equal(r.fields.sifat.value, 'Penting');
  assert.equal(r.fields.tgl_surat.value, '2026-10-08');
  assert.equal(r.fields.instansi.value, 'SDN MENTENG 01');
  assert.equal(seen.temperature, 0);
  assert.equal(seen.messages[0].content[0].text, 'document parsing.');
  assert.match(seen.messages[0].content[1].image_url.url, /^data:image\/png;base64,/);
  srv.close();
  // server mati dan cadangan dimatikan: gagal dengan jelas
  Object.assign(config.ocr, { url: 'http://localhost:1', fallback: false });
  await assert.rejects(recognize(png));
  Object.assign(config.ocr, { engine: 'tesseract', fallback: true });
});

/** PDF surat kecil buatan pdfkit. options diteruskan ke PDFDocument (mis. userPassword untuk PDF terkunci). */
async function letterPdf(options: Record<string, unknown> = {}) {
  const { default: PDFDocument } = await import('pdfkit');
  const doc = new PDFDocument({ size: 'A4', margin: 72, ...options });
  const chunks: Buffer[] = [];
  doc.on('data', (c: Buffer) => chunks.push(c));
  const done = new Promise((r) => doc.on('end', r));
  doc.font('Helvetica-Bold').fontSize(16).text('SDN UJI COBA 01', { align: 'center' });
  doc.font('Helvetica').fontSize(11).text('Jl. Merdeka No. 1, Jakarta Pusat', { align: 'center' }).moveDown(2);
  doc.fontSize(13).text('Jakarta, 8 Oktober 2026').moveDown();
  doc.text('Nomor : 005/UJI/X/2026').text('Sifat : Penting').text('Lampiran : -').text('Perihal : Undangan Rapat').moveDown();
  doc.text('Yth. Kepala Suku Dinas Pendidikan').text('di Tempat').moveDown();
  doc.text('Dengan hormat, kami mengundang Bapak dan Ibu untuk hadir dalam rapat koordinasi.').moveDown(3);
  doc.text('Kepala Sekolah,').moveDown(3).text('Budi Santoso');
  doc.end();
  await done;
  return Buffer.concat(chunks);
}

/** Server tiruan Gemini. reply menentukan status dan isi jawaban. */
async function fakeGemini(reply: (body: any) => { status?: number; json: unknown }) {
  const http = await import('node:http');
  const seen: { url?: string; headers?: any; body?: any } = {};
  const server = http.createServer((req, res) => {
    let b = ''; req.on('data', (c) => { b += c; });
    req.on('end', () => {
      Object.assign(seen, { url: req.url, headers: req.headers, body: JSON.parse(b) });
      const r = reply(seen.body);
      res.statusCode = r.status ?? 200; res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(r.json));
    });
  });
  await new Promise<void>((r) => server.listen(0, () => r()));
  return { seen, url: `http://localhost:${(server.address() as any).port}`, close: () => server.close() };
}

test('OCR Gemini: bentuk permintaan REST dan pemetaan jawaban menjadi isian', async () => {
  const { config } = await import('@/server/config');
  const { recognizeLetter } = await import('@/server/infrastructure/ocr/engine');
  const answer = {
    no_surat: { value: '421 / 123 / SDN-01 / X / 2026', confidence: 97 }, tgl_surat: { value: '8 Oktober 2026', confidence: 95 },
    perihal: { value: 'Permohonan data peserta didik', confidence: 93 }, sifat: { value: 'penting', confidence: 90 },
    lampiran: { value: '-', confidence: 88 }, instansi: { value: 'SDN MENTENG 01', confidence: 96 },
    alamat: { value: 'Jl. Besuki No. 4, Menteng', confidence: 80 }, asal: { value: '', confidence: 0 }, text: 'SDN MENTENG 01\nNomor : 421/123/SDN-01/X/2026',
  };
  const g = await fakeGemini(() => ({ json: { candidates: [{ content: { parts: [{ text: JSON.stringify(answer) }] }, finishReason: 'STOP' }] } }));
  Object.assign(config.ocr, { engine: 'auto', geminiKey: 'kunci-uji-rahasia', geminiUrl: g.url, geminiModel: 'gemini-2.5-flash' });
  try {
    const png = Buffer.from('89504e470d0a1a0a', 'hex');
    const r = await recognizeLetter(png);
    assert.equal(g.seen.url, '/v1beta/models/gemini-2.5-flash:generateContent');
    assert.equal(g.seen.headers['x-goog-api-key'], 'kunci-uji-rahasia');
    assert.ok(!g.seen.url!.includes('kunci'), 'kunci tidak boleh ada di URL');
    const parts = g.seen.body.contents[0].parts;
    assert.match(parts[0].text, /surat dinas/);
    assert.equal(parts[1].inline_data.mime_type, 'image/png');
    assert.equal(parts[1].inline_data.data, png.toString('base64'));
    assert.equal(g.seen.body.generationConfig.temperature, 0);
    assert.equal(g.seen.body.generationConfig.responseMimeType, 'application/json');
    assert.ok(g.seen.body.generationConfig.responseSchema.properties.no_surat);
    assert.equal(r.quality.engine, 'gemini');
    assert.equal(r.fields.no_surat.value, '421/123/SDN-01/X/2026');
    assert.equal(r.fields.no_surat.review, false);
    assert.equal(r.fields.tgl_surat.value, '2026-10-08'); // tanggal ditulis bebas tetap diubah ke YYYY-MM-DD
    assert.equal(r.fields.sifat.value, 'Penting');
    assert.equal(r.fields.lampiran.value, '');
    assert.equal(r.fields.alamat.review, true); // keyakinan 80 ditandai untuk diperiksa
    assert.equal(r.fields.asal, undefined);
    assert.deepEqual(r.missing, ['asal']);
    assert.match(r.text, /SDN MENTENG 01/);
    assert.equal(r.preview, undefined);
    // tanpa kunci pada mode auto, Gemini tidak dipanggil
    const { geminiEnabled } = await import('@/server/infrastructure/ocr/engine');
    config.ocr.geminiKey = '';
    assert.equal(geminiEnabled(), false);
  } finally {
    g.close();
    Object.assign(config.ocr, { engine: 'tesseract', geminiKey: '', fallback: true });
  }
});

test('OCR PDF: halaman pertama diubah menjadi PNG; PDF terkunci ditolak; Gemini gagal jatuh ke Tesseract', async () => {
  const { config } = await import('@/server/config');
  const { renderFirstPage, isPdf } = await import('@/server/infrastructure/ocr/pdf-raster');
  const { recognizeLetter } = await import('@/server/infrastructure/ocr/engine');
  const pdf = await letterPdf();
  assert.ok(isPdf(pdf));
  const png = await renderFirstPage(pdf);
  assert.equal(png.subarray(1, 4).toString(), 'PNG');
  const sharp = (await import('sharp')).default;
  const meta = await sharp(png).metadata();
  assert.ok(meta.width! >= 2000 && meta.width! <= 2400, `lebar ${meta.width}`);
  await assert.rejects(renderFirstPage(await letterPdf({ userPassword: 'rahasia' })), (e: any) => { assert.match(e.message, /kata sandi/); assert.equal(e.kind, 'invalid'); return true; });
  await assert.rejects(renderFirstPage(Buffer.from('%PDF-1.4\nrusak sama sekali')), (e: any) => { assert.equal(e.kind, 'invalid'); return true; });
  // Gemini menjawab 500: cadangan Tesseract membaca gambar PDF dan memberi peringatan
  const g = await fakeGemini(() => ({ status: 500, json: { error: { message: 'internal' } } }));
  Object.assign(config.ocr, { engine: 'gemini', geminiKey: 'kunci-uji', geminiUrl: g.url, fallback: true });
  try {
    const r = await recognizeLetter(pdf);
    assert.ok(g.seen.body, 'Gemini tidak dipanggil');
    assert.equal(r.quality.engine, 'tesseract');
    assert.match(r.quality.warnings[0], /Gemini tidak dapat dipakai/);
    assert.match(r.preview!, /^data:image\/png;base64,/);
    assert.ok(r.text.length > 20);
    assert.match(r.fields.perihal?.value || '', /Undangan Rapat/i);
    // Helvetica: huruf I kapital dan angka 1 hampir sama bentuknya, jadi keduanya diterima
    assert.match(r.fields.no_surat?.value || '', /^005\/UJ[I1]\/X\/2026$/);
    // cadangan dimatikan: kegagalan Gemini diteruskan
    config.ocr.fallback = false;
    await assert.rejects(recognizeLetter(pdf), /Gemini menjawab 500/);
  } finally {
    g.close();
    Object.assign(config.ocr, { engine: 'tesseract', geminiKey: '', fallback: true });
  }
});

test('OCR API: PDF diterima dan pratinjau halaman pertama dikembalikan', async () => {
  const f = new FormData();
  f.append('foto', new Blob([await letterPdf()], { type: 'application/pdf' }), 'surat.pdf');
  const r = await tu.call('POST', '/api/ocr/surat-masuk', f);
  assert.match(r.preview, /^data:image\/png;base64,/);
  assert.ok(r.fields && r.quality && Array.isArray(r.missing) && typeof r.text === 'string');
  const locked = new FormData();
  locked.append('foto', new Blob([await letterPdf({ userPassword: 'rahasia' })], { type: 'application/pdf' }), 'kunci.pdf');
  await expectStatus(tu.call('POST', '/api/ocr/surat-masuk', locked), 400);
});

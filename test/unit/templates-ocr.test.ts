import { test } from 'vitest';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import PizZip from 'pizzip';
import { docxToHtml, extractFields, formatValues, nomorIsUrut, renderDocx } from '@/server/infrastructure/documents/docx';
import { detectJenis, parseOutgoing } from '@/server/infrastructure/ocr/parse-letter';
import { mapGemini } from '@/server/infrastructure/ocr/gemini';
import { cleanFields, DEFAULT_NUMBERING, isAutoField, nomorDraft } from '@/domain/letter-out';
import { klasifikasiFromNomor } from '@/domain/reference';

const tpl = (name: string) => fs.readFileSync(path.join(process.cwd(), 'assets', 'templates', name));
const text = async (docx: Buffer) => (await docxToHtml(docx)).replace(/<img[^>]*>/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

test('template kantor: placeholder berspasi dan nama lazim dikenali sebagai isian otomatis', () => {
  const f = extractFields(tpl('surat-dinas-sudin.docx'));
  const own = f.filter((x) => !isAutoField(x)).map((x) => x.name);
  // tujuan_surat, tanggal_surat, nomor_klasifikasi, dan data penanda tangan diisi formulir bawaan
  assert.deepEqual(own.sort(), ['isi_surat', 'tembusan_surat']);
  assert.equal(f.find((x) => x.name === 'isi_surat')?.type, 'rich');
  assert.equal(nomorIsUrut(tpl('surat-dinas-sudin.docx')), true);
  assert.equal(nomorIsUrut(tpl('balasan-pkl.docx')), false);
});

test('baris tabel berisi placeholder menjadi isian tabel yang diulang per baris', async () => {
  const buf = tpl('balasan-pkl.docx');
  const f = extractFields(buf);
  const t = f.find((x) => x.type === 'table')!;
  assert.equal(t.name, 'tabel_1');
  assert.deepEqual(t.columns!.map((c) => c.name), ['no', 'nama_siswa', 'nisn', 'jurusan', 'no_hp']);
  assert.equal(t.columns![0].auto, true);
  assert.ok(!f.some((x) => x.name === 'nama_siswa'), 'kolom tabel bukan isian sendiri');
  const fields = cleanFields(f, { tabel_1: [{ nama_siswa: 'Andi', nisn: '001', jurusan: 'TKJ', no_hp: '0812', liar: 'x' }, { nama_siswa: 'Budi', nisn: '002' }] });
  assert.ok(!fields.tabel_1.includes('liar'), 'kolom yang tidak dikenal dibuang');
  const out = renderDocx(buf, { ...formatValues(f, fields), nomor_urut: '012' });
  const s = await text(out);
  assert.match(s, /1\. Andi 001 TKJ 0812/);
  assert.match(s, /2\. Budi 002/);
  assert.match(s, /012\/HM\.03\.04/);
});

test('halaman lampiran ditambahkan di akhir surat dengan rujukan nomor dan tanggal', async () => {
  const out = renderDocx(tpl('surat-dinas-sudin.docx'), { isi_surat: 'Isi' }, [], {
    judul: 'Daftar susunan panitia', html: '<table><tbody><tr><th><p>No</p></th><th><p>Nama</p></th></tr><tr><td><p>1</p></td><td><p>Nahdiana</p></td></tr></tbody></table>',
    rujukan: [['Lampiran', 'Surat Kepala Dinas'], ['Nomor', 'e-0779/PK.00.00'], ['Tanggal', '16 Oktober 2026']],
  });
  const xml = new PizZip(out).file('word/document.xml')!.asText();
  assert.match(xml, /<w:br w:type="page"\/>/);
  const s = await text(out);
  assert.match(s, /DAFTAR SUSUNAN PANITIA/);
  assert.match(s, /e-0779\/PK\.00\.00/);
  assert.match(s, /Nahdiana/);
});

test('nomor dari pola kantor: urut teks, urut angka, dan urut kosong', () => {
  const cfg = { ...DEFAULT_NUMBERING, format: '{urut}/{kode}' };
  assert.equal(nomorDraft(cfg, { urut: 'e-0779', kode: 'PK.00.00', unit: '', tglSurat: '2026-10-16' }), 'e-0779/PK.00.00');
  assert.equal(nomorDraft(cfg, { urut: '7', kode: 'PK.00.00', unit: '', tglSurat: '2026-10-16' }), '007/PK.00.00');
  assert.equal(nomorDraft(cfg, { urut: '', kode: 'HM.03.04', unit: '', tglSurat: '2026-10-16' }), '……/HM.03.04');
});

test('kode klasifikasi dikenali di dalam nomor surat', () => {
  const kodes = ['PK.00', 'PK.00.00', 'HM.03.04'];
  assert.equal(klasifikasiFromNomor('e-0779/PK.00.00', kodes), 'PK.00.00');
  assert.equal(klasifikasiFromNomor('12/hm.03.04/2026', kodes), 'HM.03.04');
  assert.equal(klasifikasiFromNomor('421/123/SDN/X/2026', kodes), null);
});

test('OCR surat keluar: tujuan, penanda tangan, dan jenis dari judul', () => {
  const lines = [
    'NOTA DINAS', 'SUKU DINAS PENDIDIKAN WILAYAH II', 'Kepada : Kepala Dinas Pendidikan Provinsi DKI Jakarta',
    'Nomor : 0812/PK.00.00', 'Tanggal : 13 Oktober 2026', 'Sifat : Penting', 'Lampiran : 1 berkas', 'Perihal : Realisasi Capaian Kerja Triwulan III',
    'Sehubungan dengan pelaksanaan program', 'Kepala Suku Dinas Pendidikan Wilayah II', 'Bakwan Ferizan Ginting', 'NIP. 197401091994121001',
  ].map((t) => ({ text: t, conf: 95 }));
  const r = parseOutgoing(lines);
  assert.equal(r.fields.nomor_surat.value, '0812/PK.00.00');
  assert.equal(r.fields.tujuan.value, 'Kepala Dinas Pendidikan Provinsi DKI Jakarta');
  assert.equal(r.fields.penandatangan.value, 'Bakwan Ferizan Ginting');
  assert.equal(r.fields.jenis.value, 'Nota Dinas');
  assert.equal(r.fields.lampiran.value, '1 berkas');
  assert.deepEqual(r.missing, []);
  assert.equal(detectJenis(['DINAS PENDIDIKAN', 'SURAT TUGAS', 'NOMOR e-0779/PK.00.00']), 'Surat Tugas');
  assert.equal(detectJenis(['Sehubungan dengan laporan kegiatan yang panjang sekali dan bukan judul surat sama sekali']), null);
});

test('Gemini surat keluar: isian keluar dipetakan, kode klasifikasi dirapikan', () => {
  const r = mapGemini({
    nomor_surat: { value: 'e-0779 / PK.00.00', confidence: 96 }, tgl_surat: { value: '2026-10-16', confidence: 95 }, perihal: { value: 'Susunan panitia JSSE', confidence: 90 },
    tujuan: { value: 'Terlampir', confidence: 88 }, jenis: { value: 'Surat Tugas', confidence: 95 }, kode_klasifikasi: { value: 'pk. 00.00', confidence: 90 },
    lampiran: { value: '-', confidence: 80 }, text: 'SURAT TUGAS',
  }, 'keluar');
  assert.equal(r.fields.nomor_surat.value, 'e-0779/PK.00.00');
  assert.equal(r.fields.kode_klasifikasi.value, 'PK.00.00');
  assert.equal(r.fields.jenis.value, 'Surat Tugas');
  assert.deepEqual(r.missing, []);
});

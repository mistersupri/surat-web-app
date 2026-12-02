import PizZip from 'pizzip';
import Docxtemplater from 'docxtemplater';
import mammoth from 'mammoth';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { invalid, isAppError, unavailable } from '@/domain/errors';
import { hariTanggalIndo, tanggalIndo } from '@/domain/calendar';
import { pdfToPageImages } from './pages';
import { BAWAAN, SISTEM_FIELDS, tableRows, type TemplateField } from '@/domain/letter-out';
import type { DefaultTemplate, DocumentRenderer, LampiranPage, RenderValues } from '@/server/application/ports';
import { richToBlocks, richToRuns, textWidth } from './rich-ooxml';

const run = promisify(execFile);

/** Field yang diisi sistem, tidak muncul di form. Nama lain penanda tangan (nama_penandatangan, ...) ikut dikenali. */
export const SYSTEM_FIELDS = SISTEM_FIELDS;

/** Field yang lazim boleh kosong (misalnya surat tanpa lampiran). Admin dapat mengubahnya per template. */
const OPTIONAL_BY_DEFAULT = new Set(['lampiran', 'sifat', 'tembusan', 'tembusan_surat']);

const PLACEHOLDER = /\{\{\s*([A-Za-z0-9_]+)\s*\}\}/g;
const ONLY_PLACEHOLDER = /^\s*\{\{\s*([A-Za-z0-9_]+)\s*\}\}\s*$/;
const T_TEXT = /<w:t(?: [^>]*)?>([\s\S]*?)<\/w:t>/g;
const textOf = (xml: string) => [...xml.matchAll(T_TEXT)].map((m) => m[1]).join('');

function paragraphsText(xml: string) {
  return (xml.match(/<w:p[ >][\s\S]*?<\/w:p>/g) || []).map(textOf);
}

const humanize = (name: string) =>
  name
    .split('_')
    .map((w) => (w === 'nip' ? 'NIP' : w === 'nisn' ? 'NISN' : w === 'hp' ? 'HP' : w === 'no' ? 'No.' : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(' ');

function guessType(name: string): TemplateField['type'] {
  if (/^tanggal/.test(name)) return 'date';
  // Isi utama surat memakai editor kaya (tabel, daftar, tebal). Penggal kalimat pendek tetap beberapa baris biasa.
  if (/^(isi|uraian)/.test(name)) return 'rich';
  if (/(^dasar|^agenda|^maksud|^penutup|^tembusan|_surat$)/.test(name) && name !== 'nomor_surat' && name !== 'tgl_surat') return 'textarea';
  return 'text';
}

/** Kolom nomor urut pada tabel berulang: diisi 1, 2, 3, ... bila dikosongkan. */
const NUMBER_COLUMN = /^(no|nomor|no_urut|urut)$/;
const ROW = /<w:tr[ >][\s\S]*?<\/w:tr>/g;
const CELL = /<w:tc[ >][\s\S]*?<\/w:tc>/g;

/**
 * Baris tabel berulang: setiap sel yang berisi teks memuat tepat satu placeholder, sedikitnya dua kolom
 * (mis. {{no}} | {{nama_siswa}} | {{nisn}}). Baris seperti ini diisi sebanyak data yang diketik pengguna.
 * Penamaan tabel_1, tabel_2, ... mengikuti urutan di dokumen sehingga sama saat dibaca dan saat diisi.
 */
export function repeatRows(documentXml: string): { row: string; name: string; columns: string[] }[] {
  const out: { row: string; name: string; columns: string[] }[] = [];
  for (const m of documentXml.matchAll(ROW)) {
    const row = m[0];
    if (row.indexOf('<w:tbl', 5) >= 0) continue; // tabel bersarang: lewati
    const texts = (row.match(CELL) || []).map((c) => textOf(c).trim()).filter(Boolean);
    if (texts.length < 2) continue;
    const cols = texts.map((t) => ONLY_PLACEHOLDER.exec(t)?.[1]);
    if (cols.some((c) => !c) || new Set(cols).size !== cols.length) continue;
    out.push({ row, name: `tabel_${out.length + 1}`, columns: cols as string[] });
  }
  return out;
}

/** Baca placeholder dari file DOCX (isi, header, footer). Urutan sesuai kemunculan; baris tabel berulang menjadi satu isian tabel. */
export function extractFields(buffer: Buffer): TemplateField[] {
  let zip: PizZip;
  try {
    zip = new PizZip(buffer);
  } catch {
    throw invalid('File bukan DOCX yang valid');
  }
  if (!zip.file('word/document.xml')) throw invalid('File bukan DOCX yang valid');
  const tables = repeatRows(zip.file('word/document.xml')!.asText());
  const tableOf = new Map<string, (typeof tables)[number]>();
  for (const t of tables) for (const c of t.columns) tableOf.set(c, t);
  const names = zip.file(/^word\/(document|header\d*|footer\d*)\.xml$/).map((f) => f.name);
  const seen = new Set<string>();
  const fields: TemplateField[] = [];
  for (const n of names) {
    for (const text of paragraphsText(zip.file(n)!.asText())) {
      for (const m of text.matchAll(PLACEHOLDER)) {
        const name = m[1];
        const table = n === 'word/document.xml' ? tableOf.get(name) : undefined;
        if (table) {
          if (seen.has(table.name)) continue;
          seen.add(table.name);
          const columns = table.columns.map((c) => ({ name: c, label: humanize(c), ...(NUMBER_COLUMN.test(c) ? { auto: true } : {}) }));
          const label = `Tabel ${table.name.slice(6)}: ${columns.filter((c) => !c.auto).map((c) => c.label).join(', ')}`;
          fields.push({ name: table.name, label, type: 'table', required: true, columns });
          continue;
        }
        if (seen.has(name)) continue;
        seen.add(name);
        const sistem = SYSTEM_FIELDS.has(name);
        fields.push({ name, label: humanize(name), type: guessType(name), required: !sistem && !BAWAAN.has(name) && !OPTIONAL_BY_DEFAULT.has(name), sistem });
      }
    }
  }
  return fields;
}

/** Ulangi baris tabel: penanda buka di teks pertama baris, penanda tutup di teks terakhir (beda sel = baris diulang). */
function loopRows(documentXml: string) {
  let xml = documentXml;
  for (const t of repeatRows(documentXml)) {
    const open = /<w:t(?: [^>]*)?>/.exec(t.row)!;
    const at = open.index + open[0].length;
    const close = t.row.lastIndexOf('</w:t>');
    const looped = `${t.row.slice(0, at)}{{#${t.name}}}${t.row.slice(at, close)}{{/${t.name}}}${t.row.slice(close)}`;
    xml = xml.replace(t.row, () => looped);
  }
  return xml;
}

/**
 * "{{nomor_surat}}/{{nomor_klasifikasi}}": template yang menulis nomor sebagai urut/kode. Di template seperti ini
 * {{nomor_surat}} hanya nomor urutnya, agar kode klasifikasi tidak tertulis dua kali.
 */
export function nomorIsUrut(buffer: Buffer) {
  try {
    const xml = new PizZip(buffer).file('word/document.xml')?.asText() ?? '';
    return paragraphsText(xml).some((t) => /\{\{\s*nomor(?:_surat)?\s*\}\}\s*\/\s*\{\{\s*(?:nomor_klasifikasi|kode_klasifikasi|klasifikasi)\s*\}\}/.test(t));
  } catch {
    return false;
  }
}

const RICH_MARK = (i: number) => `RICHFIELDMARK${i}X`;
const PARAGRAPH = /<w:p(?: [^>]*)?>[\s\S]*?<\/w:p>/g;

/**
 * Ganti penanda isian kaya dengan XML hasil editor. Bila penanda berdiri sendiri di paragrafnya, seluruh paragraf
 * diganti blok (paragraf, daftar, tabel) yang mewarisi gaya paragraf itu; bila berada di tengah kalimat, isinya
 * disisipkan sebagai run dengan baris baru.
 */
function injectRich(xml: string, rich: Map<string, string>, width: number) {
  return xml.replace(PARAGRAPH, (para) => {
    const marks = [...rich.keys()].filter((m) => para.includes(m));
    if (!marks.length) return para;
    const text = textOf(para);
    if (marks.length === 1 && !text.replace(marks[0], '').trim()) {
      const pPr = (/<w:pPr>[\s\S]*?<\/w:pPr>/.exec(para)?.[0] ?? '').replace(/<w:rPr>[\s\S]*?<\/w:rPr>/, '');
      const at = para.indexOf(marks[0]);
      const runStart = Math.max(para.lastIndexOf('<w:r>', at), para.lastIndexOf('<w:r ', at));
      const rPr = runStart >= 0 ? (/^<w:r(?: [^>]*)?>\s*(<w:rPr>[\s\S]*?<\/w:rPr>)?/.exec(para.slice(runStart))?.[1] ?? '') : '';
      return richToBlocks(rich.get(marks[0])!, { pPr, rPr, width });
    }
    return para.replace(/<w:r(?: [^>]*)?>(?:(?!<\/w:r>)[\s\S])*?<\/w:r>/g, (run) => {
      const m = marks.find((k) => run.includes(k));
      if (!m) return run;
      const rPr = /<w:rPr>[\s\S]*?<\/w:rPr>/.exec(run)?.[0] ?? '';
      const t = /<w:t(?: [^>]*)?>([\s\S]*?)<\/w:t>/.exec(run)?.[1] ?? '';
      const [before, after] = [t.slice(0, t.indexOf(m)), t.slice(t.indexOf(m) + m.length)];
      const piece = (s: string) => (s ? `<w:r>${rPr}<w:t xml:space="preserve">${s}</w:t></w:r>` : '');
      return piece(before) + richToRuns(rich.get(m)!, rPr) + piece(after);
    });
  });
}

/** Huruf dan ukuran yang paling sering dipakai isi dokumen, agar halaman lampiran serupa dengan suratnya. */
function bodyRunProps(xml: string) {
  const count = (re: RegExp) => {
    const n = new Map<string, number>();
    for (const m of xml.matchAll(re)) n.set(m[0], (n.get(m[0]) || 0) + 1);
    return [...n.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
  };
  return `<w:rPr>${count(/<w:rFonts [^>]*\/>/g)}${count(/<w:sz w:val="\d+"\/>/g)}</w:rPr>`;
}


function lampiranXml(page: LampiranPage, documentXml: string) {
  const width = textWidth(documentXml);
  const rPr = bodyRunProps(documentXml);
  const left = Math.round(width * 0.45);
  const tab = left + 1300;
  const run = (t: string) => `<w:r>${rPr}<w:t xml:space="preserve">${esc(t)}</w:t></w:r>`;
  const head = page.rujukan.map(([k, v]) =>
    `<w:p><w:pPr><w:tabs><w:tab w:val="left" w:pos="${tab}"/></w:tabs><w:spacing w:after="0"/><w:ind w:left="${tab + 250}" w:hanging="${tab + 250 - left}"/></w:pPr>${run(k)}<w:r>${rPr}<w:tab/></w:r>${run(`: ${v}`)}</w:p>`).join('');
  const title = page.judul.trim()
    ? `<w:p><w:pPr><w:jc w:val="center"/><w:spacing w:before="360" w:after="240"/></w:pPr><w:r>${rPr.replace('</w:rPr>', '<w:b/></w:rPr>')}<w:t xml:space="preserve">${esc(page.judul.trim().toUpperCase())}</w:t></w:r></w:p>`
    : '<w:p><w:pPr><w:spacing w:after="240"/></w:pPr></w:p>';
  return `<w:p><w:r><w:br w:type="page"/></w:r></w:p>${head}${title}${richToBlocks(page.html, { pPr: '', rPr, width })}`;
}


/**
 * Isi template dengan data. Field bertipe date diformat tanggal Indonesia lebih dahulu (formatValues).
 * richFields: nama isian yang nilainya HTML dari editor kaya; diubah menjadi paragraf, daftar, dan tabel Word.
 * lampiran: halaman lampiran tambahan di akhir surat.
 */
export function renderDocx(buffer: Buffer, values: RenderValues, richFields: string[] = [], lampiran?: LampiranPage | null): Buffer {
  const zip = new PizZip(buffer);
  const docXml = zip.file('word/document.xml');
  if (docXml) zip.file('word/document.xml', loopRows(docXml.asText()));
  const rich = new Map<string, string>();
  const data: RenderValues = { ...values };
  richFields.forEach((name, i) => {
    const v = data[name];
    if (typeof v !== 'string' || !v) return;
    rich.set(RICH_MARK(i), v);
    data[name] = RICH_MARK(i);
  });
  const doc = new Docxtemplater(zip, {
    delimiters: { start: '{{', end: '}}' },
    paragraphLoop: true,
    linebreaks: true,
    nullGetter: () => '',
    // Placeholder berspasi ({{ isi_surat }}) sama dengan tanpa spasi.
    parser: (tag: string) => ({ get: (scope: Record<string, unknown>) => (tag.trim() === '.' ? scope : scope?.[tag.trim()]) }),
  });
  try {
    doc.render(data);
  } catch (e) {
    const err = e as { properties?: { explanation?: string }; message?: string };
    throw invalid(`Template tidak dapat diproses: ${err.properties?.explanation || err.message}`);
  }
  const out = doc.getZip();
  if (rich.size) {
    const width = textWidth(out.file('word/document.xml')?.asText() ?? '');
    for (const f of out.file(/^word\/(document|header\d*|footer\d*)\.xml$/)) {
      const xml = f.asText();
      if ([...rich.keys()].some((m) => xml.includes(m))) out.file(f.name, injectRich(xml, rich, width));
    }
  }
  if (lampiran && lampiran.html) {
    const xml = out.file('word/document.xml')!.asText();
    const at = xml.lastIndexOf('<w:sectPr');
    if (at > 0) out.file('word/document.xml', xml.slice(0, at) + lampiranXml(lampiran, xml) + xml.slice(at));
  }
  return out.generate({ type: 'nodebuffer', compression: 'DEFLATE' });
}

/** Tanggal acara memakai nama hari (Senin, 1 Desember 2026); tanggal lain cukup tanggalnya. */
const WITH_DAY = /(hari|kegiatan|acara|rapat|pelaksanaan)/;

export function formatValues(fields: TemplateField[], raw: Record<string, unknown>): RenderValues {
  const out: RenderValues = {};
  for (const f of fields) {
    const v = raw[f.name];
    if (f.type === 'table') {
      const rows = Array.isArray(v) ? (v as Record<string, string>[]) : tableRows(typeof v === 'string' ? v : '');
      const autoCols = (f.columns || []).filter((c) => c.auto).map((c) => c.name);
      out[f.name] = rows.map((r, i) => {
        const row = { ...r };
        for (const c of autoCols) if (!row[c]?.trim()) row[c] = `${i + 1}.`;
        return row;
      });
      continue;
    }
    if (v == null || v === '') {
      out[f.name] = '';
      continue;
    }
    if (f.type === 'date') out[f.name] = WITH_DAY.test(f.name) ? hariTanggalIndo(String(v)) : tanggalIndo(String(v));
    else out[f.name] = String(v);
  }
  return out;
}

export async function docxToHtml(buffer: Buffer) {
  const r = await mammoth.convertToHtml({ buffer });
  // Butir daftar dari isi kaya berbentuk "1.<tab>teks". Di Word tab berhenti di indentasi; di pratinjau HTML
  // tab selebar kolom isian (12ch), jadi cukup diganti spasi agar nomor dan teks tidak berjauhan.
  return r.value.replace(/(<p[^>]*>(?:<(?:strong|em|u|s)>)*)(\d+\.|•|–)\t/g, '$1$2&nbsp;&nbsp;');
}

/** LibreOffice memakai satu profil pengguna bersama; dua konversi bersamaan saling mengunci, jadi dijalankan bergiliran. */
let pdfQueue: Promise<unknown> = Promise.resolve();
const oneAtATime = <T,>(fn: () => Promise<T>): Promise<T> => { const run = pdfQueue.then(fn, fn); pdfQueue = run.catch(() => {}); return run; };

export const docxToPdf = (buffer: Buffer) => oneAtATime(() => convertToPdf(buffer));

async function convertToPdf(buffer: Buffer) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'surat-pdf-'));
  const src = path.join(dir, `${crypto.randomUUID()}.docx`);
  try {
    await fs.writeFile(src, buffer);
    await run('soffice', [
      '-env:UserInstallation=file:///tmp/surat-lo-profile',
      '--headless', '--convert-to', 'pdf', '--outdir', dir, src,
    ], { timeout: 90000 });
    return await fs.readFile(src.replace(/\.docx$/, '.pdf'));
  } catch (e) {
    if (isAppError(e)) throw e;
    throw unavailable('Konversi PDF tidak tersedia di server ini (LibreOffice tidak ditemukan atau gagal). Gunakan DOCX atau cetak dari pratinjau');
  } finally {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

/** Pratinjau terakhir per isi dokumen: mengetik yang tidak mengubah surat (mis. berpindah isian) tidak memanggil LibreOffice lagi. */
const pageCache = new Map<string, string[]>();
const CACHE_MAX = 24;

/**
 * Halaman surat sebagai gambar, hasil render LibreOffice (sama dengan unduhan PDF). Null bila LibreOffice tidak tersedia,
 * sehingga pemanggil jatuh ke pratinjau HTML.
 */
export async function docxToPages(buffer: Buffer): Promise<string[] | null> {
  const key = crypto.createHash('sha1').update(buffer).digest('hex');
  const hit = pageCache.get(key);
  if (hit) { pageCache.delete(key); pageCache.set(key, hit); return hit; }
  try {
    const pages = await pdfToPageImages(await docxToPdf(buffer));
    if (!pages.length) return null;
    pageCache.set(key, pages);
    if (pageCache.size > CACHE_MAX) pageCache.delete(pageCache.keys().next().value as string);
    return pages;
  } catch {
    return null;
  }
}

/* ---------- Pembuat DOCX sederhana untuk template bawaan ---------- */

const esc = (s: unknown) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export interface Paragraph { text?: string; align?: string; bold?: boolean; size?: number; after?: number; left?: number; hanging?: number; tabs?: number[]; border?: boolean; caps?: boolean }

function paraXml(p: Paragraph) {
  const { text = '', align = 'both', bold = false, size = 24, after = 120, left = 0, hanging = 0, tabs = [], border = false, caps = false } = p;
  const rpr = `<w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:cs="Times New Roman"/>${bold ? '<w:b/>' : ''}${caps ? '<w:caps/>' : ''}<w:sz w:val="${size}"/></w:rPr>`;
  const runs = String(text)
    .split('\t')
    .map((seg, i) => `${i > 0 ? `<w:r>${rpr}<w:tab/></w:r>` : ''}<w:r>${rpr}<w:t xml:space="preserve">${esc(seg)}</w:t></w:r>`)
    .join('');
  const tabXml = tabs.length ? `<w:tabs>${tabs.map((t) => `<w:tab w:val="left" w:pos="${t}"/>`).join('')}</w:tabs>` : '';
  const ind = left || hanging ? `<w:ind w:left="${left}" ${hanging ? `w:hanging="${hanging}"` : ''}/>` : '';
  const bdr = border ? '<w:pBdr><w:bottom w:val="single" w:sz="12" w:space="4" w:color="000000"/></w:pBdr>' : '';
  return `<w:p><w:pPr>${bdr}${tabXml}<w:spacing w:after="${after}" w:line="276" w:lineRule="auto"/>${ind}<w:jc w:val="${align}"/></w:pPr>${runs}</w:p>`;
}

export function buildDocx(paragraphs: Paragraph[]): Buffer {
  const zip = new PizZip();
  zip.file('[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`);
  zip.file('_rels/.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`);
  const body = paragraphs.map(paraXml).join('');
  zip.file('word/document.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1418" w:bottom="1134" w:left="1418" w:header="709" w:footer="709" w:gutter="0"/></w:sectPr></w:body></w:document>`);
  return zip.generate({ type: 'nodebuffer', compression: 'DEFLATE' });
}

const kop: Paragraph[] = [
  { text: '{{kop_instansi}}', align: 'center', bold: true, size: 28, after: 0, caps: true },
  { text: '{{kop_alamat}}', align: 'center', size: 20, after: 200, border: true },
];
const ttd: Paragraph[] = [
  { text: '', after: 240 },
  { text: '{{penandatangan_jabatan}}', align: 'left', left: 5200, after: 0 },
  { text: '', after: 720 },
  { text: '{{penandatangan_nama}}', align: 'left', left: 5200, bold: true, after: 0 },
  { text: 'NIP {{penandatangan_nip}}', align: 'left', left: 5200, after: 0 },
];
const row = (label: string, ph: string): Paragraph => ({ text: `${label}\t: ${ph}`, align: 'left', tabs: [1800], left: 1800, hanging: 1800, after: 40 });

/**
 * Template kantor (kop Suku Dinas Pendidikan Wilayah II Jakarta Pusat), dibaca dari assets/templates. Placeholder-nya
 * memakai nama yang lazim di kantor ({{tujuan_surat}}, {{nomor_klasifikasi}}, {{nomor_urut}}) dan dikenali otomatis.
 */
const OFFICE_TEMPLATES: (Omit<DefaultTemplate, 'docx'> & { file: string })[] = [
  { nama: 'Surat Dinas (kop Sudin)', kode: 'sudin-surat-dinas', jenis: 'Surat Dinas', deskripsi: 'Surat dinas dengan kop kantor: isi bebas dengan tabel, tembusan.', file: 'surat-dinas-sudin.docx' },
  { nama: 'Balasan Permohonan PKL/Magang', kode: 'sudin-balasan-pkl', jenis: 'Surat Dinas', deskripsi: 'Tanggapan permohonan praktik kerja lapangan, dengan daftar siswa.', kode_klasifikasi: 'HM.03.04', file: 'balasan-pkl.docx' },
];

export const DEFAULT_TEMPLATES: (Omit<DefaultTemplate, 'docx'> & { paragraphs: Paragraph[] })[] = [
  {
    kode: 'undangan',
    nama: 'Surat Undangan',
    jenis: 'Surat Undangan',
    deskripsi: 'Undangan rapat atau kegiatan kepada pihak luar.',
    paragraphs: [
      ...kop,
      { text: '{{kota}}, {{tanggal}}', align: 'right', after: 200 },
      row('Nomor', '{{nomor_surat}}'),
      row('Sifat', '{{sifat}}'),
      row('Lampiran', '{{lampiran}}'),
      { ...row('Perihal', '{{perihal}}'), bold: true, after: 240 },
      { text: 'Yth. {{nama_penerima}}', align: 'left', after: 0 },
      { text: 'di', align: 'left', after: 0 },
      { text: '{{alamat_penerima}}', align: 'left', after: 240 },
      { text: 'Dengan hormat,' },
      { text: 'Sehubungan dengan {{dasar_surat}}, kami mengundang Bapak/Ibu untuk menghadiri {{nama_kegiatan}} pada:', after: 160 },
      row('Hari/Tanggal', '{{tanggal_kegiatan}}'),
      row('Waktu', '{{waktu_kegiatan}}'),
      row('Tempat', '{{tempat_kegiatan}}'),
      { ...row('Agenda', '{{agenda}}'), after: 200 },
      { text: 'Demikian disampaikan. Atas perhatian dan kehadiran Bapak/Ibu, kami ucapkan terima kasih.' },
      ...ttd,
    ],
  },
  {
    kode: 'tugas',
    nama: 'Surat Tugas',
    jenis: 'Surat Tugas',
    deskripsi: 'Penugasan pegawai untuk suatu kegiatan.',
    paragraphs: [
      ...kop,
      { text: 'SURAT TUGAS', align: 'center', bold: true, after: 0 },
      { text: 'Nomor: {{nomor_surat}}', align: 'center', after: 240 },
      { text: 'Dasar: {{dasar}}', align: 'left', after: 200 },
      { text: 'Memberikan tugas kepada:', align: 'left', after: 120 },
      row('Nama', '{{nama_pegawai}}'),
      row('NIP', '{{nip}}'),
      row('Pangkat', '{{pangkat}}'),
      { ...row('Jabatan', '{{jabatan}}'), after: 200 },
      { text: 'Untuk {{maksud}}.', after: 160 },
      row('Tempat', '{{tempat}}'),
      row('Mulai', '{{tanggal_mulai}}'),
      { ...row('Selesai', '{{tanggal_selesai}}'), after: 200 },
      { text: 'Demikian surat tugas ini dibuat untuk dilaksanakan dengan penuh tanggung jawab.' },
      { text: '{{kota}}, {{tanggal}}', align: 'left', left: 5200, after: 0 },
      ...ttd,
    ],
  },
  {
    kode: 'keterangan',
    nama: 'Surat Keterangan',
    jenis: 'Surat Keterangan',
    deskripsi: 'Keterangan resmi tentang seorang pegawai.',
    paragraphs: [
      ...kop,
      { text: 'SURAT KETERANGAN', align: 'center', bold: true, after: 0 },
      { text: 'Nomor: {{nomor_surat}}', align: 'center', after: 240 },
      { text: 'Yang bertanda tangan di bawah ini menerangkan bahwa:', after: 120 },
      row('Nama', '{{nama_pegawai}}'),
      row('NIP', '{{nip}}'),
      row('Jabatan', '{{jabatan}}'),
      { ...row('Unit Kerja', '{{unit_kerja}}'), after: 200 },
      { text: '{{isi_surat}}', after: 200 },
      { text: 'Demikian surat keterangan ini dibuat untuk dipergunakan sebagaimana mestinya.' },
      { text: '{{kota}}, {{tanggal}}', align: 'left', left: 5200, after: 0 },
      ...ttd,
    ],
  },
  {
    kode: 'nota-dinas',
    nama: 'Nota Dinas',
    jenis: 'Nota Dinas',
    deskripsi: 'Komunikasi tertulis antar pejabat di lingkungan internal.',
    paragraphs: [
      ...kop,
      { text: 'NOTA DINAS', align: 'center', bold: true, after: 240 },
      row('Kepada', '{{kepada}}'),
      row('Dari', '{{dari}}'),
      row('Tanggal', '{{tanggal}}'),
      row('Nomor', '{{nomor}}'),
      row('Sifat', '{{sifat}}'),
      row('Lampiran', '{{lampiran}}'),
      { ...row('Hal', '{{hal}}'), bold: true, after: 200 },
      { text: '{{isi}}', after: 200 },
      { text: '{{penutup}}' },
      ...ttd,
    ],
  },
  {
    kode: 'pengantar',
    nama: 'Surat Pengantar',
    jenis: 'Surat Pengantar',
    deskripsi: 'Pengantar pengiriman dokumen atau data.',
    paragraphs: [
      ...kop,
      { text: '{{kota}}, {{tanggal}}', align: 'right', after: 200 },
      row('Nomor', '{{nomor_surat}}'),
      row('Lampiran', '{{lampiran}}'),
      { ...row('Perihal', '{{perihal}}'), bold: true, after: 240 },
      { text: 'Yth. {{nama_penerima}}', align: 'left', after: 0 },
      { text: 'di', align: 'left', after: 0 },
      { text: '{{alamat_penerima}}', align: 'left', after: 240 },
      { text: '{{isi_surat}}', after: 200 },
      { text: 'Demikian disampaikan, atas perhatian Bapak/Ibu kami ucapkan terima kasih.' },
      ...ttd,
    ],
  },
];

/** Adaptor DocumentRenderer: docxtemplater untuk isi, mammoth untuk pratinjau HTML, LibreOffice untuk PDF. */
export const docxRenderer: DocumentRenderer = {
  extractFields,
  formatValues,
  render: renderDocx,
  nomorIsUrut,
  toHtml: docxToHtml,
  toPages: docxToPages,
  toPdf: docxToPdf,
  defaultTemplates: () => [
    ...DEFAULT_TEMPLATES.map(({ paragraphs, ...t }) => ({ ...t, docx: () => buildDocx(paragraphs) })),
    ...OFFICE_TEMPLATES.map(({ file, ...t }) => ({ ...t, docx: () => fsSync.readFileSync(path.join(process.cwd(), 'assets', 'templates', file)) })),
  ],
};

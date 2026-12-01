import { config } from '@/server/config';
import type { OcrEngine, OcrKind, OcrResult } from '@/server/application/ports';
import { recognizeGemini } from './gemini';
import { detectJenis, parseOutgoing } from './parse-letter';
import { isPdf, renderFirstPageInfo } from './pdf-raster';
import { recognize as recognizeLocal } from './tesseract';

/** Gemini dipakai bila diminta tegas, atau pada mode auto bila kuncinya tersedia. */
export const geminiEnabled = () => {
  const e = config.ocr.engine;
  return e === 'gemini' || ((e === 'auto' || e === '') && !!config.ocr.geminiKey);
};

/** Hasil pembaca bawaan (diurai sebagai surat masuk) diubah ke isian surat keluar, ditambah jenis surat dari judulnya. */
function localFor(kind: OcrKind, r: OcrResult & { lines?: { text: string; conf: number }[] }): OcrResult {
  const lines = r.lines || r.text.split('\n').map((text) => ({ text, conf: r.quality.meanConf }));
  if (kind === 'keluar') {
    const p = parseOutgoing(lines);
    const warnings = r.quality.warnings.filter((w) => !w.startsWith('Belum terbaca'));
    if (p.missing.length) warnings.push(`Belum terbaca: ${p.missing.join(', ')}. Isi manual.`);
    return { ...r, fields: p.fields, missing: p.missing, quality: { ...r.quality, warnings } };
  }
  const jenis = detectJenis(lines.map((l) => l.text));
  return jenis ? { ...r, fields: { ...r.fields, jenis: { value: jenis, conf: 90 } } } : r;
}

/**
 * Pintu masuk OCR. PDF diubah dahulu menjadi gambar halaman pertama (dikembalikan juga sebagai pratinjau),
 * lalu dibaca Gemini bila aktif. Bila Gemini gagal dan cadangan aktif, dibaca Tesseract (atau mesin jarak jauh).
 * `pages`: jumlah halaman PDF; halaman setelah halaman pertama biasanya lampiran.
 */
export async function recognizeLetter(input: Buffer, kind: OcrKind = 'masuk'): Promise<OcrResult> {
  let image = input;
  let preview: string | undefined;
  let pages: number | undefined;
  if (isPdf(input)) {
    const info = await renderFirstPageInfo(input);
    image = info.png;
    pages = info.pages;
    preview = `data:image/png;base64,${image.toString('base64')}`;
  }
  const extra = { ...(preview ? { preview } : {}), ...(pages ? { pages } : {}) };
  const notes: string[] = [];
  if (geminiEnabled()) {
    try {
      return { ...(await recognizeGemini(image, kind)), ...extra };
    } catch (e) {
      if (!config.ocr.fallback) throw e;
      console.warn('OCR Gemini gagal, memakai Tesseract:', (e as Error).message);
      notes.push('Gemini tidak dapat dipakai, memakai pembaca bawaan. Periksa setiap isian dengan teliti.');
    }
  }
  const r = localFor(kind, (await recognizeLocal(image)) as OcrResult);
  if (notes.length) r.quality = { ...r.quality, warnings: [...notes, ...r.quality.warnings] };
  return { ...r, ...extra };
}

export const ocrEngine: OcrEngine = { recognize: recognizeLetter };

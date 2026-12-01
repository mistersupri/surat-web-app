import { config } from '@/server/config';
import type { OcrKind, OcrResult } from '@/server/application/ports';
import { cleanNomor, needsReview, normalizeSifat, parseDate } from './parse-letter';

const mimeOf = (b: Buffer) => (b[0] === 0x89 ? 'image/png' : b.subarray(0, 4).toString() === 'RIFF' ? 'image/webp' : 'image/jpeg');


/** Isian yang diminta dari model, sama dengan keluaran penguraian Tesseract. */
const FIELDS = {
  masuk: ['no_surat', 'tgl_surat', 'perihal', 'jenis', 'sifat', 'lampiran', 'instansi', 'unit_kerja', 'alamat', 'asal', 'kode_klasifikasi'],
  keluar: ['nomor_surat', 'tgl_surat', 'perihal', 'jenis', 'sifat', 'lampiran', 'tujuan', 'instansi', 'unit_kerja', 'penandatangan', 'kode_klasifikasi'],
} as const;
const REQUIRED = { masuk: ['no_surat', 'tgl_surat', 'asal', 'perihal'], keluar: ['nomor_surat', 'tgl_surat', 'perihal', 'tujuan'] };

const COMMON = [
  'Ambil isian berikut persis seperti tertulis di surat. Jangan menebak: bila tidak ada atau tidak terbaca, isi value dengan string kosong dan confidence 0.',
  '- tgl_surat: tanggal surat dalam format YYYY-MM-DD.',
  '- perihal: isi perihal atau hal, tanpa label.',
  '- jenis: jenis surat dari judulnya, salah satu dari Nota Dinas, Surat Tugas, Surat Edaran, Surat Keputusan, Surat Keterangan, Surat Pengantar, Undangan, Pemberitahuan, Laporan. Surat biasa tanpa judul khusus: Surat Dinas.',
  '- sifat: salah satu dari Biasa, Segera, Penting, Rahasia.',
  '- lampiran: isi lampiran tanpa label, mis. "1 berkas" atau "2 (dua) lembar". Bila tertulis "-" atau tidak ada lampiran, isi "-".',
  '- kode_klasifikasi: kode klasifikasi arsip di dalam nomor surat, biasanya huruf dan angka bertitik seperti PK.00.00 atau HM.03.04. Kosong bila tidak ada.',
];

export const GEMINI_PROMPTS: Record<OcrKind, string> = {
  masuk: [
    'Anda membaca foto halaman pertama surat dinas berbahasa Indonesia yang diterima kantor.',
    ...COMMON,
    '- no_surat: nomor surat (setelah label Nomor).',
    '- instansi: nama instansi pengirim pada kop surat (mis. Dinas Pendidikan Provinsi DKI Jakarta).',
    '- unit_kerja: unit kerja pengirim di bawah instansi pada kop, bila ada (mis. Suku Dinas Pendidikan Wilayah II, Bidang SMP).',
    '- alamat: alamat pada kop surat, tanpa nomor telepon, email, atau situs.',
    '- asal: jabatan penanda tangan surat (mis. Kepala Sekolah), tanpa nama orangnya.',
    'confidence: seberapa yakin Anda bahwa value benar, bilangan bulat 0 sampai 100.',
    'text: seluruh teks halaman, baris demi baris.',
  ].join('\n'),
  keluar: [
    'Anda membaca halaman pertama surat dinas berbahasa Indonesia yang dibuat dan ditandatangani kantor sendiri dan akan dikirim.',
    ...COMMON,
    '- nomor_surat: nomor surat lengkap setelah label Nomor (mis. e-0779/PK.00.00).',
    '- tujuan: penerima surat setelah "Yth." atau "Kepada", berupa jabatan atau nama (mis. Kepala Satuan Pendidikan). Untuk surat tugas, isi pihak yang ditugaskan bila tertulis, atau "Terlampir".',
    '- instansi: instansi penerima bila tertulis (mis. SMA Negeri 1 Jakarta), tanpa kata "di".',
    '- unit_kerja: unit kerja penerima di dalam instansinya bila tertulis (mis. Bidang SMP).',
    '- penandatangan: nama orang yang menandatangani (baris di atas NIP), tanpa NIP dan jabatan.',
    'confidence: seberapa yakin Anda bahwa value benar, bilangan bulat 0 sampai 100.',
    'text: seluruh teks halaman, baris demi baris.',
  ].join('\n'),
};
/** Untuk kompatibilitas: perintah surat masuk. */
export const GEMINI_PROMPT = GEMINI_PROMPTS.masuk;

const fieldSchema = {
  type: 'OBJECT',
  properties: { value: { type: 'STRING' }, confidence: { type: 'INTEGER' } },
  required: ['value', 'confidence'],
};
export const geminiSchema = (kind: OcrKind) => ({
  type: 'OBJECT',
  properties: { ...Object.fromEntries(FIELDS[kind].map((f) => [f, fieldSchema])), text: { type: 'STRING' } },
  required: [...FIELDS[kind], 'text'],
});
export const GEMINI_SCHEMA = geminiSchema('masuk');

interface GeminiField { value?: unknown; confidence?: unknown }

/** Normalisasi satu isian dari model memakai aturan yang sama dengan penguraian Tesseract. */
function normalize(field: string, raw: string): string | null {
  const v = raw.replace(/\s+/g, ' ').trim();
  if (field === 'lampiran') return /^[-–_.]*$/.test(v) ? '' : v.replace(/[.,;:]+$/, '');
  if (!v) return null;
  if (field === 'tgl_surat') {
    const iso = v.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (iso && Number(iso[2]) >= 1 && Number(iso[2]) <= 12 && Number(iso[3]) >= 1 && Number(iso[3]) <= 31) return v;
    return parseDate(v);
  }
  if (field === 'sifat') return normalizeSifat(v);
  if (field === 'no_surat' || field === 'nomor_surat') return cleanNomor(v);
  if (field === 'kode_klasifikasi') return v.replace(/\s+/g, '').toUpperCase();
  return v.replace(/[,;]+$/, '');
}

/** Ubah JSON jawaban model menjadi bentuk OcrResult. Diekspor agar dapat diuji tanpa jaringan. */
export function mapGemini(data: Record<string, unknown>, kind: OcrKind = 'masuk'): OcrResult {
  const fields: OcrResult['fields'] = {};
  for (const f of FIELDS[kind]) {
    const item = data[f] as GeminiField | string | undefined;
    const rawValue = typeof item === 'string' ? item : item?.value;
    if (typeof rawValue !== 'string') continue;
    const value = normalize(f, rawValue);
    if (value == null) continue;
    const c = Number(typeof item === 'object' ? item?.confidence : NaN);
    // Model tanpa skor dianggap kurang yakin agar isiannya ditandai untuk diperiksa.
    const conf = Number.isFinite(c) ? Math.round(Math.min(100, Math.max(0, c))) : 70;
    if (f !== 'lampiran' && conf === 0) continue;
    fields[f] = { value, conf, review: needsReview(f, conf) };
  }
  const missing = REQUIRED[kind].filter((k) => !fields[k]);
  const confs = Object.values(fields).map((x) => x.conf);
  const meanConf = confs.length ? Math.round(confs.reduce((a, b) => a + b, 0) / confs.length) : 0;
  const warnings: string[] = [];
  if (missing.length) warnings.push(`Belum terbaca: ${missing.join(', ')}. Isi manual.`);
  return { fields, missing, quality: { engine: 'gemini', meanConf, warnings }, text: typeof data.text === 'string' ? data.text : '' };
}

/** Ambil JSON dari teks jawaban. Model kadang membungkusnya dengan pagar kode Markdown. */
function parseJson(text: string): Record<string, unknown> {
  const t = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  const obj = JSON.parse(t);
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) throw new Error('Jawaban Gemini bukan objek JSON');
  return obj as Record<string, unknown>;
}

/**
 * Baca foto surat dengan Gemini lewat REST generateContent. Foto dikirim ke Google.
 * Kunci API hanya dikirim di header, tidak pernah di URL atau log.
 */
export async function recognizeGemini(image: Buffer, kind: OcrKind = 'masuk'): Promise<OcrResult> {
  const { geminiKey, geminiModel, geminiUrl, timeoutMs } = config.ocr;
  if (!geminiKey) throw new Error('GEMINI_API_KEY belum diatur');
  const body = {
    contents: [{ role: 'user', parts: [{ text: GEMINI_PROMPTS[kind] }, { inline_data: { mime_type: mimeOf(image), data: image.toString('base64') } }] }],
    generationConfig: { temperature: 0, responseMimeType: 'application/json', responseSchema: geminiSchema(kind) },
  };
  const res = await fetch(`${geminiUrl.replace(/\/$/, '')}/v1beta/models/${encodeURIComponent(geminiModel)}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': geminiKey },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`Gemini menjawab ${res.status}`);
  const json = await res.json();
  const cand = json?.candidates?.[0];
  const text = (cand?.content?.parts || []).map((p: { text?: string }) => p.text || '').join('');
  if (!text) throw new Error(`Gemini tidak mengembalikan teks${cand?.finishReason ? ` (${cand.finishReason})` : ''}`);
  return mapGemini(parseJson(text), kind);
}

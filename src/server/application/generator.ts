import { forbidden, notFound } from '@/domain/errors';
import {
  BAWAAN_ALIAS, cleanFields, DEFAULT_NUMBERING, nomorDraft, type BawaanKey, type NumberingConfig, type TemplateField,
} from '@/domain/letter-out';
import { RICH_MAX, richIsEmpty } from '@/domain/rich-text';
import { tanggalIndo } from '@/domain/calendar';
import { can } from '@/domain/roles';
import { int, oneOf, today } from '@/domain/validation';
import type { Ctx, Deps } from './context';
import type { LampiranPage, Repos } from './ports';

type Body = Record<string, unknown>;

/**
 * Buat Surat dari template: isi template DOCX lalu tampilkan atau unduh hasilnya (Word, atau PDF bila LibreOffice ada).
 * Tidak menyimpan apa pun: surat dicetak dan ditandatangani di luar aplikasi, lalu dicatat sebagai surat keluar.
 */
interface Draft {
  fields: Record<string, string>;
  perihal: string; kepada: string; instansi: string; unit: string; tempat: string;
  tgl_surat: string; urut: string; kode: string; sifat: string; lampiran: string;
  penandatangan_id: number | null;
  lampiran_judul: string; lampiran_isi: string;
}

const text = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max);

function draftOf(b: Body): Draft {
  return {
    fields: {},
    perihal: text(b.perihal, 500),
    kepada: text(b.tujuan, 500),
    instansi: text(b.instansi, 200),
    unit: text(b.unit_kerja, 200),
    tempat: text(b.tempat, 200),
    tgl_surat: (b.tgl_surat as string) || today(),
    // Nomor urut, atau nomor lengkap lama (nomor_surat) dari formulir sebelumnya.
    urut: text(b.nomor_urut ?? b.nomor_surat, 120),
    kode: text(b.kode_klasifikasi, 30).toUpperCase(),
    sifat: text(b.sifat, 40),
    lampiran: text(b.lampiran, 200),
    penandatangan_id: int(b.penandatangan_id, 'Penandatangan', { required: false }),
    lampiran_judul: text(b.lampiran_judul, 200),
    lampiran_isi: String(b.lampiran_isi ?? '').slice(0, RICH_MAX),
  };
}

/** Nilai placeholder: field isian, kolom bawaan (dengan nama lain yang lazim), dan field sistem (kop, penanda tangan, nomor). */
async function buildValues(d: Deps, r: Repos, draft: Draft, fields: TemplateField[], nomorIsUrut: boolean) {
  const inst = (await r.settings.get<Record<string, string>>('instansi')) || {};
  const cfg = (await r.settings.get<NumberingConfig>('penomoran')) || DEFAULT_NUMBERING;
  const signer = draft.penandatangan_id ? await r.users.signer(draft.penandatangan_id) : null;
  const nomor = nomorDraft(cfg, { urut: draft.urut, kode: draft.kode || null, unit: inst.kode_unit || '', tglSurat: draft.tgl_surat });
  const urut = nomorDraft({ ...cfg, format: '{urut}' }, { urut: draft.urut, kode: null, unit: '', tglSurat: draft.tgl_surat });
  // "Kepada": jabatan penerima, lalu unit kerja dan instansinya (unit kerja adalah bagian dari instansi), satu per baris.
  const kepada = [draft.kepada, draft.unit, draft.instansi].filter((x, i, a) => x && a.indexOf(x) === i).join('\n');
  const bawaan: Record<BawaanKey, string> = {
    perihal: draft.perihal, kepada, instansi: draft.instansi, unit: draft.unit, tempat: draft.tempat || inst.kota || '',
    tanggal: tanggalIndo(draft.tgl_surat), sifat: draft.sifat, lampiran: draft.lampiran || '-', kode: draft.kode, urut,
  };
  const aliases = Object.fromEntries(Object.entries(BAWAAN_ALIAS).map(([name, key]) => [name, bawaan[key]]));
  const signerValues = {
    penandatangan: signer?.nama || '', penandatangan_nama: signer?.nama || '', penandatangan_jabatan: signer?.jabatan || '',
    penandatangan_nip: signer?.nip || '', penandatangan_pangkat: signer?.pangkat || '',
    nama_penandatangan: signer?.nama || '', jabatan_penandatangan: signer?.jabatan || '', nip_penandatangan: signer?.nip || '', pangkat_penandatangan: signer?.pangkat || '',
  };
  const own = Object.fromEntries(fields.filter((f) => f.name in draft.fields).map((f) => [f.name, draft.fields[f.name]]));
  const values = {
    ...d.documents.formatValues(fields.filter((f) => f.name in draft.fields), own),
    ...aliases,
    nomor_surat: nomorIsUrut ? urut : nomor, nomor,
    kop_instansi: inst.nama || '', kop_alamat: inst.alamat || '', kota: inst.kota || '',
    ...signerValues,
  };
  const lampiran: LampiranPage | null = richIsEmpty(draft.lampiran_isi) ? null : {
    judul: draft.lampiran_judul, html: draft.lampiran_isi,
    rujukan: [
      ['Lampiran', `Surat ${signer?.jabatan || inst.nama || ''}`.trim()],
      ['Nomor', nomor],
      ['Tanggal', tanggalIndo(draft.tgl_surat)],
    ],
  };
  return { values, lampiran, nomor };
}

const richNames = (fields: TemplateField[]) => fields.filter((f) => f.type === 'rich').map((f) => f.name);

async function render(d: Deps, ctx: Ctx, b: Body) {
  if (!can.writeOut(ctx.actor)) throw forbidden('Peran Anda tidak dapat membuat surat');
  const r = d.uow.read;
  const tv = await r.templates.versionWithTemplate(int(b.template_version_id, 'Template'));
  if (!tv || !tv.template_aktif) throw notFound('Template tidak ditemukan');
  const draft = draftOf(b);
  draft.fields = cleanFields(tv.fields, b.fields as Record<string, unknown>);
  const file = await d.files.read(tv.file_path);
  const { values, lampiran, nomor } = await buildValues(d, r, draft, tv.fields, d.documents.nomorIsUrut(file));
  return { docx: d.documents.render(file, values, richNames(tv.fields), lampiran), nomor };
}

export async function preview(d: Deps, ctx: Ctx, b: Body) {
  const { docx, nomor } = await render(d, ctx, b);
  // `halaman`: gambar hasil render (setia pada Word dan PDF), bila tersedia. `html`: pratinjau sederhana, juga cadangan bila halaman tidak ada.
  const [html, halaman] = await Promise.all([d.documents.toHtml(docx), d.documents.toPages(docx)]);
  return { html, halaman: halaman ?? undefined, nomor };
}

export async function download(d: Deps, ctx: Ctx, b: Body, format: unknown) {
  const fmt = oneOf(format || 'docx', ['docx', 'pdf'] as const, 'Format');
  let buf = (await render(d, ctx, b)).docx;
  if (fmt === 'pdf') buf = await d.documents.toPdf(buf);
  const name = String(b.perihal || 'surat').slice(0, 60).replace(/[^A-Za-z0-9._-]+/g, '_') || 'surat';
  return {
    body: buf, filename: `${name}.${fmt}`,
    mime: fmt === 'pdf' ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  };
}

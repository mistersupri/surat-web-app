'use client';
import { Combobox } from '@/components/ui/combobox';
import { Field } from '@/components/app/form-field';
import { useInstansiOptions, useKlasifikasiOptions, type InstansiOption } from './api';

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
/** Instansi yang namanya sama persis dengan isian (tanpa membedakan huruf besar). */
export const findInstansi = (list: InstansiOption[], nama: string) => list.find((x) => same(x.nama, nama));

/**
 * Kode klasifikasi arsip: ketik kode atau nama untuk memilih dari daftar Kepgub. Nama klasifikasi tampil di bawahnya,
 * sehingga salah ketik langsung terlihat. Kode yang belum terdaftar tetap boleh dipakai.
 */
export function KlasifikasiField({ value, onChange, label = 'Klasifikasi arsip', hint, className, note }: {
  value: string; onChange: (v: string) => void; label?: string; hint?: string; className?: string; note?: React.ReactNode;
}) {
  const opts = useKlasifikasiOptions().data || [];
  const hit = value ? opts.find((o) => o.kode.toUpperCase() === value.trim().toUpperCase()) : undefined;
  const info = !value ? (hint ?? (opts.length ? 'Ketik kode atau nama, lalu pilih dari daftar.' : 'Daftar kode belum diisi. Admin dapat mengimpornya di Klasifikasi Arsip.'))
    : hit ? hit.nama : 'Kode ini belum ada di daftar klasifikasi.';
  return (
    <Field className={className} label={label} hint={info}>
      {(p) => <>
        <Combobox {...p} mono allowCustom normalizeCustom={(v) => v.toUpperCase()} value={value} onChange={onChange}
          options={opts.map((o) => ({ value: o.kode, description: o.nama }))}
          placeholder="Pilih klasifikasi" searchPlaceholder="Cari kode atau nama klasifikasi…" emptyLabel="Tanpa klasifikasi" />
        {note}
      </>}
    </Field>
  );
}

/**
 * Instansi lalu unit kerjanya (unit kerja adalah bagian dari instansi). Keduanya dapat dipilih dari daftar atau
 * diketik bebas. Daftar unit mengikuti instansi yang dipilih.
 */
export function InstansiUnitFields({ instansi, unit, onInstansi, onUnit, instansiLabel = 'Instansi', unitLabel = 'Unit kerja', instansiHint, notes, className }: {
  instansi: string; unit: string; onInstansi: (v: string, picked: InstansiOption | undefined) => void; onUnit: (v: string) => void;
  instansiLabel?: string; unitLabel?: string; instansiHint?: string; notes?: { instansi?: React.ReactNode; unit?: React.ReactNode }; className?: string;
}) {
  const list = useInstansiOptions().data || [];
  const picked = instansi ? findInstansi(list, instansi) : undefined;
  const units = picked?.units || [];
  return (
    <>
      <Field className={className} label={instansiLabel} hint={instansiHint ?? 'Ketik untuk memilih dari daftar instansi, atau tulis yang baru.'}>{(p) => <>
        <Combobox {...p} allowCustom value={instansi} onChange={(v) => onInstansi(v, findInstansi(list, v))}
          options={list.map((x) => ({ value: x.nama, description: x.singkatan || undefined }))}
          placeholder="Pilih atau tulis instansi" searchPlaceholder="Cari instansi…" />
        {notes?.instansi}
      </>}</Field>
      <Field className={className} label={unitLabel}
        hint={!instansi ? 'Pilih instansinya dahulu, lalu unit kerjanya (bila ada).' : units.length ? `Unit kerja di ${picked!.singkatan || picked!.nama}. Boleh ditulis lain.` : 'Kosongkan bila surat ditujukan ke instansinya langsung.'}>{(p) => <>
        <Combobox {...p} allowCustom value={unit} onChange={onUnit}
          options={units.map((u) => ({ value: u }))}
          placeholder={instansi ? 'Pilih atau tulis unit kerja' : 'Pilih instansi dahulu'} searchPlaceholder="Cari unit kerja…" emptyLabel="Tanpa unit kerja" />
        {notes?.unit}
      </>}</Field>
    </>
  );
}

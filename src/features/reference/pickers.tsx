'use client';
import { useId } from 'react';
import { Input } from '@/components/ui/input';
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
  const listId = useId();
  const opts = useKlasifikasiOptions().data || [];
  const hit = value ? opts.find((o) => o.kode.toUpperCase() === value.trim().toUpperCase()) : undefined;
  const info = !value ? (hint ?? (opts.length ? 'Ketik kode atau nama, lalu pilih dari daftar.' : 'Daftar kode belum diisi. Admin dapat mengimpornya di Klasifikasi Arsip.'))
    : hit ? hit.nama : 'Kode ini belum ada di daftar klasifikasi.';
  return (
    <Field className={className} label={label} hint={info}>
      {(p) => <>
        <Input {...p} list={listId} value={value} onChange={(e) => onChange(e.target.value.toUpperCase())} autoComplete="off" spellCheck={false} className="font-mono" placeholder="Mis. PK.00.00" />
        <datalist id={listId}>{opts.map((o) => <option key={o.kode} value={o.kode}>{o.nama}</option>)}</datalist>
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
  const instId = useId();
  const unitId = useId();
  const list = useInstansiOptions().data || [];
  const picked = instansi ? findInstansi(list, instansi) : undefined;
  const units = picked?.units || [];
  return (
    <>
      <Field className={className} label={instansiLabel} hint={instansiHint ?? 'Ketik untuk memilih dari daftar instansi, atau tulis yang baru.'}>{(p) => <>
        <Input {...p} list={instId} value={instansi} onChange={(e) => onInstansi(e.target.value, findInstansi(list, e.target.value))} autoComplete="off" />
        <datalist id={instId}>{list.map((x) => <option key={x.id} value={x.nama}>{x.singkatan || ''}</option>)}</datalist>
        {notes?.instansi}
      </>}</Field>
      <Field className={className} label={unitLabel}
        hint={!instansi ? 'Pilih instansinya dahulu, lalu unit kerjanya (bila ada).' : units.length ? `Unit kerja di ${picked!.singkatan || picked!.nama}. Boleh ditulis lain.` : 'Kosongkan bila surat ditujukan ke instansinya langsung.'}>{(p) => <>
        <Input {...p} list={unitId} value={unit} onChange={(e) => onUnit(e.target.value)} autoComplete="off" />
        <datalist id={unitId}>{units.map((u) => <option key={u} value={u} />)}</datalist>
        {notes?.unit}
      </>}</Field>
    </>
  );
}

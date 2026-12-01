'use client';
import { Suspense } from 'react';
import { Guard } from '@/components/app/guard';
import { can } from '@/domain/roles';
import { KlasifikasiPage } from '@/features/admin/klasifikasi-page';

export default function Page() { return <Guard allow={can.manageIn}><Suspense><KlasifikasiPage /></Suspense></Guard>; }

import type { Metadata } from 'next';
import { Suspense } from 'react';
import { ArchivePage } from '@/features/archive/archive-page';

export const metadata: Metadata = { title: 'Arsip' };
export default function Page() { return <Suspense><ArchivePage /></Suspense>; }

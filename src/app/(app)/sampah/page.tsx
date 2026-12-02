'use client';
import { Guard } from '@/components/app/guard';
import { can } from '@/domain/roles';
import { TrashPage } from '@/features/admin/trash-page';

export default function Page() { return <Guard allow={(u) => can.manageIn(u) || can.admin(u)}><TrashPage /></Guard>; }

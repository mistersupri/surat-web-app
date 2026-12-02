'use client';
import { Guard } from '@/components/app/guard';
import { can } from '@/domain/roles';
import { RolesPage } from '@/features/admin/roles-page';

export default function Page() { return <Guard allow={can.admin}><RolesPage /></Guard>; }

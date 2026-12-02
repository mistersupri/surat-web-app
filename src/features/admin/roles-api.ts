import { useQuery } from '@tanstack/react-query';
import type { PermissionInfo } from '@/domain/permissions';
import { api } from '@/lib/api-client';

export interface RoleMember { id: number; username: string; nama: string; jabatan: string | null; unit_nama: string | null }
export interface RoleItem { id: number; kode: string; nama: string; ringkas: string; izin: string[]; terkunci: boolean; anggota: number; anggota_daftar: RoleMember[] }
export interface RolesData { katalog: PermissionInfo[]; kelompok: string[]; peran: RoleItem[] }

/** Daftar peran beserta katalog izin dan anggotanya (hanya admin). */
export const useRoles = () => useQuery({ queryKey: ['peran'], queryFn: () => api.get<RolesData>('/peran') });

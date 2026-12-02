import { forbidden, invalid, notFound } from '@/domain/errors';
import { can, ROLE_INFO, ROLE_LABEL, ROLES, type Role } from '@/domain/roles';
import { oneOf } from '@/domain/validation';
import { auditFor, runBulk, type Ctx, type Deps } from './context';

/**
 * Halaman Peran: tugas tiap peran dalam alur surat, siapa saja anggotanya, dan penetapan peran ke pengguna.
 * Setiap pengguna memegang satu peran; menetapkan peran berarti mengganti peran pengguna itu.
 */
type Body = Record<string, unknown>;
const requireAdmin = (ctx: Ctx) => { if (!can.admin(ctx.actor)) throw forbidden('Hanya admin yang dapat mengatur peran'); };

export async function list(d: Deps, ctx: Ctx) {
  requireAdmin(ctx);
  const users = (await d.uow.read.users.options()) as unknown as { id: number; username: string; nama: string; jabatan: string | null; role: Role; unit_nama: string | null }[];
  return ROLES.map((role) => ({
    role, label: ROLE_LABEL[role], ringkas: ROLE_INFO[role].ringkas, kemampuan: ROLE_INFO[role].kemampuan,
    anggota: users.filter((u) => u.role === role).map((u) => ({ id: u.id, username: u.username, nama: u.nama, jabatan: u.jabatan, unit_nama: u.unit_nama })),
  }));
}

/** Tetapkan peran untuk beberapa pengguna. Yang gagal dilaporkan tanpa membatalkan yang lain. */
export function assign(d: Deps, ctx: Ctx, b: Body) {
  requireAdmin(ctx);
  const role = oneOf(b.role, ROLES, 'Peran');
  return runBulk(b.ids, (id) => d.uow.run(async (r) => {
    const nama = await r.users.name(id);
    if (!nama) throw notFound('Pengguna tidak ditemukan');
    const cur = (await r.users.options() as unknown as { id: number; role: Role }[]).find((u) => u.id === id);
    if (!cur) throw invalid(`${nama} tidak aktif. Aktifkan akunnya dahulu di menu Pengguna`);
    if (cur.role === role) return;
    if (id === ctx.actor.id) throw invalid('Anda tidak dapat mengubah peran akun sendiri');
    if (cur.role === 'superadmin' && (await r.users.countActiveByRole('superadmin')) <= 1) throw invalid('Harus ada minimal satu Admin Sistem aktif');
    await r.users.setRole(id, role);
    // Hak akses berubah, jadi sesi lama dihentikan agar pengguna masuk dengan peran barunya.
    await r.sessions.deleteForUser(id);
    await auditFor(r, ctx, 'PERAN_DITETAPKAN', 'user', id, { dari: cur.role, ke: role, nama });
  }));
}

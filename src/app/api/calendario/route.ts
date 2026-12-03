import { AccessError, guarded, requireUser } from "@/lib/access";
import { isManager, isSuperadmin } from "@/lib/auth";
import { calendario, mesesDoCalendario } from "@/lib/calendario";

/**
 * GET /api/calendario?mes=AAAA-MM — a grade empresa × passo do fechamento do mês (src/lib/calendario.ts).
 * Sem mês (ou mês fora do calendário) = o mais recente. Quem vê: superadmin e admins (como o Control).
 */
export const GET = guarded(async (request: Request) => {
  const user = await requireUser();
  if (!isManager(user.role)) throw new AccessError(403, "só administradores veem o calendário de fechamento");
  const meses = mesesDoCalendario();
  const pedido = new URL(request.url).searchParams.get("mes");
  const mes = pedido && meses.includes(pedido) ? pedido : meses.at(-1) ?? null;
  const [dados] = mes ? await calendario(user, [mes]) : [];
  return Response.json({
    meses, mes, podeEditarPassos: isSuperadmin(user.role),
    passos: dados?.passos ?? [], empresas: dados?.empresas ?? [], atrasados: dados?.atrasados ?? 0,
  });
});

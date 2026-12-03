import { prisma } from "@/lib/db";
import { AccessError, RequestError, assertCompany, guarded, requireUser } from "@/lib/access";
import { isManager } from "@/lib/auth";
import { limparCacheDoCalendario, mesesDoCalendario } from "@/lib/calendario";

/**
 * Marcar / desmarcar um passo MANUAL do calendário numa empresa, num mês (dono, 2026-12-03: admins marcam, fica quem
 * e quando, dá pra desfazer). POST { stepId, companyId, mes } marca; DELETE { … } desfaz. Passo automático não se
 * marca à mão (400); empresa de outro grupo = 404; mês fora do calendário = 400.
 */
async function validar(request: Request) {
  const user = await requireUser();
  if (!isManager(user.role)) throw new AccessError(403, "só administradores marcam o fechamento");
  const body = await request.json().catch(() => ({}));
  const companyId = String(body.companyId ?? "");
  await assertCompany(user, companyId);
  const mes = String(body.mes ?? "");
  if (!mesesDoCalendario().includes(mes)) throw new RequestError(400, "mês fora do calendário de fechamento");
  const passo = await prisma.closeStep.findUnique({ where: { id: String(body.stepId ?? "") } });
  if (!passo || !passo.active) throw new RequestError(400, "passo não existe");
  if (passo.auto) throw new RequestError(400, "esse passo é automático — o sistema marca sozinho pelos dados");
  return { user, companyId, mes, stepId: passo.id };
}

export const POST = guarded(async (request: Request) => {
  const { user, companyId, mes, stepId } = await validar(request);
  const ja = await prisma.closeTick.findUnique({ where: { stepId_companyId_month: { stepId, companyId, month: mes } } });
  if (ja) throw new RequestError(409, "esse passo já está marcado");
  await prisma.closeTick.create({ data: { stepId, companyId, month: mes, userId: user.id } });
  limparCacheDoCalendario();
  return Response.json({ ok: true });
});

export const DELETE = guarded(async (request: Request) => {
  const { companyId, mes, stepId } = await validar(request);
  const { count } = await prisma.closeTick.deleteMany({ where: { stepId, companyId, month: mes } });
  if (!count) throw new AccessError(404, "esse passo não está marcado");
  limparCacheDoCalendario();
  return Response.json({ ok: true });
});

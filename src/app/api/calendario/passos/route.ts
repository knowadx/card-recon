import { prisma } from "@/lib/db";
import { AccessError, RequestError, guarded, requireUser } from "@/lib/access";
import { isSuperadmin } from "@/lib/auth";
import { limparCacheDoCalendario } from "@/lib/calendario";

/**
 * Passos do calendário de fechamento — só o superadmin muda (dono, 2026-12-03).
 *  POST   { name, dueDay }      cria um passo MANUAL (vai pro fim da lista)
 *  PATCH  { id, name?, dueDay? } muda o dia (qualquer passo) e o nome (só manual — o automático tem nome fixo)
 *  DELETE { id }                tira um passo MANUAL da lista (as marcações antigas ficam guardadas)
 * dueDay = dia do mês seguinte em que vence (1 a 31; mês mais curto = último dia).
 */
async function superadmin() {
  const user = await requireUser();
  if (!isSuperadmin(user.role)) throw new AccessError(403, "só o superadmin muda os passos do calendário");
  return user;
}
function dia(v: unknown): number {
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1 || n > 31) throw new RequestError(400, "dia inválido (1 a 31)");
  return n;
}
function nome(v: unknown): string {
  const s = String(v ?? "").trim();
  if (!s || s.length > 80) throw new RequestError(400, "nome do passo: de 1 a 80 caracteres");
  return s;
}
async function passo(id: unknown) {
  const p = await prisma.closeStep.findUnique({ where: { id: String(id ?? "") } });
  if (!p || !p.active) throw new AccessError(404, "passo não existe");
  return p;
}

export const POST = guarded(async (request: Request) => {
  await superadmin();
  const body = await request.json().catch(() => ({}));
  const ultimo = await prisma.closeStep.aggregate({ _max: { position: true } });
  const criado = await prisma.closeStep.create({ data: { name: nome(body.name), dueDay: dia(body.dueDay), position: (ultimo._max.position ?? 0) + 1 } });
  limparCacheDoCalendario();
  return Response.json(criado, { status: 201 });
});

export const PATCH = guarded(async (request: Request) => {
  await superadmin();
  const body = await request.json().catch(() => ({}));
  const p = await passo(body.id);
  const data: { name?: string; dueDay?: number } = {};
  if (body.dueDay !== undefined) data.dueDay = dia(body.dueDay);
  if (body.name !== undefined) {
    if (p.auto) throw new RequestError(400, "o nome de um passo automático é fixo");
    data.name = nome(body.name);
  }
  const salvo = await prisma.closeStep.update({ where: { id: p.id }, data });
  limparCacheDoCalendario();
  return Response.json(salvo);
});

export const DELETE = guarded(async (request: Request) => {
  await superadmin();
  const body = await request.json().catch(() => ({}));
  const p = await passo(body.id);
  if (p.auto) throw new RequestError(400, "passo automático não sai da lista");
  await prisma.closeStep.update({ where: { id: p.id }, data: { active: false } });
  limparCacheDoCalendario();
  return Response.json({ ok: true });
});

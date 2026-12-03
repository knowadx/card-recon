import { AccessError, guarded, requireUser } from "@/lib/access";
import { isManager } from "@/lib/auth";
import { dadosDoControle } from "@/lib/controle";

/** Control — o que já foi importado e categorizado, por conta e mês. A regra mora em src/lib/controle.ts. */
export const GET = guarded(async () => {
  const user = await requireUser();
  if (!isManager(user.role)) throw new AccessError(403, "só administradores veem o Control");
  return Response.json(await dadosDoControle(user));
});

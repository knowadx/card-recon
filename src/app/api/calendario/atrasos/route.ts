import { guarded, requireUser } from "@/lib/access";
import { isManager } from "@/lib/auth";
import { atrasadosDoUsuario } from "@/lib/calendario";

/** GET /api/calendario/atrasos — o contador vermelho do menu (passos atrasados, todos os meses do calendário).
 *  Quem não é admin não vê o calendário: 0 (o menu pergunta pra todo mundo). */
export const GET = guarded(async () => {
  const user = await requireUser();
  return Response.json({ atrasados: isManager(user.role) ? await atrasadosDoUsuario(user) : 0 });
});

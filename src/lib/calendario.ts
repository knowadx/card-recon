import { prisma } from "@/lib/db";
import type { AppUser } from "@/lib/access";
import { dadosDoControle } from "@/lib/controle";
import { resumoDoMes } from "@/lib/mesFechado";
import { ondeCobrancasDoMes } from "@/lib/cobrancasMeta";

/**
 * Calendário de fechamento do mês — decisões do dono em 2026-12-03 (uma a uma):
 *  - tela própria no PixelFinance: grade EMPRESA × PASSO, cada passo com o dia do mês SEGUINTE em que vence;
 *  - começa no fechamento de novembro/2026 (os meses antigos ficam só no Control);
 *  - 4 passos automáticos, marcados pelos MESMOS dados do Control e do Fechamento Meta (nenhuma fórmula nova):
 *      importacao    — todas as contas da empresa importadas do dia 1 ao último (= Control)
 *      codigos_meta  — nenhuma cobrança Meta da Revolut sem o código facebk (= passo 2 do Fechamento)
 *      pdfs_meta     — nenhuma cobrança Meta com código sem a fatura PDF (= passo 3 do Fechamento)
 *      categorizacao — nenhum lançamento do mês sem categoria (= Control)
 *    e passos manuais (comprovantes, enviar ao contador, os que o superadmin criar), marcados por um admin;
 *  - um passo só "aplica" onde faz sentido no mês (importar: empresa com conta em uso; códigos: com cobrança Meta na
 *    Revolut; PDFs: com cobrança Meta; categorizar: com lançamento; manuais: todas) — o resto é "—" e não atrasa;
 *  - atrasado = aplica, não está feito e hoje (em Brasília) já passou do vencimento. Aviso só na tela + contador no menu.
 */
export const INICIO_DO_CALENDARIO = "2026-11";
export const PASSOS_AUTOMATICOS = ["importacao", "codigos_meta", "pdfs_meta", "categorizacao"] as const;
export type PassoAutomatico = (typeof PASSOS_AUTOMATICOS)[number];

/**
 * O dia vira à meia-noite de BRASÍLIA (dono, 2026-12-03: "mudar já para meia-noite") — não à meia-noite UTC, que é
 * 21h de Brasília. Vale pro "atrasado" e pra lista de meses. AAAA-MM-DD do instante `d` no horário de Brasília.
 */
const FUSO = "America/Sao_Paulo";
const dataLocal = new Intl.DateTimeFormat("en-CA", { timeZone: FUSO, year: "numeric", month: "2-digit", day: "2-digit" });
export const diaEmBrasilia = (d = new Date()) => dataLocal.format(d);

function mesSeguinte(m: string): string {
  const [y, mm] = m.split("-").map(Number);
  return new Date(Date.UTC(y, mm, 1)).toISOString().slice(0, 7);
}

/** Dia em que o passo do mês `mes` vence: o dia `dia` do mês seguinte (mês mais curto = o último dia dele). */
export function vencimento(mes: string, dia: number): string {
  const [y, mm] = mes.split("-").map(Number); // mm 1..12 → o mês seguinte é o índice mm (0-based)
  const ultimo = new Date(Date.UTC(y, mm + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, mm, Math.min(Math.max(1, dia), ultimo))).toISOString().slice(0, 10);
}

/** Meses com fechamento em andamento ou já vencido: do início do calendário até o mês ANTERIOR ao atual. */
export function mesesDoCalendario(hoje = new Date()): string[] {
  const atual = diaEmBrasilia(hoje).slice(0, 7);
  const out: string[] = [];
  for (let m = INICIO_DO_CALENDARIO; m < atual; m = mesSeguinte(m)) out.push(m);
  return out;
}

export type Celula = { aplica: boolean; feito: boolean; atrasado: boolean; detalhe: string | null; marcadoPor?: string | null; marcadoEm?: string | null };
export type PassoDoMes = { id: string; name: string; auto: string | null; info: string | null; dueDay: number; vence: string };
export type MesDoCalendario = {
  mes: string;
  passos: PassoDoMes[];
  empresas: Array<{ id: string; name: string; color: string; celulas: Record<string, Celula> }>;
  atrasados: number;
};

/** A grade de cada mês pedido, no escopo do usuário (o Control e o Fechamento já filtram por ele). */
export async function calendario(user: AppUser, meses: string[]): Promise<MesDoCalendario[]> {
  if (!meses.length) return [];
  const [controle, passos] = await Promise.all([
    dadosDoControle(user),
    prisma.closeStep.findMany({ where: { active: true }, orderBy: [{ position: "asc" }, { createdAt: "asc" }] }),
  ]);
  // linhas = empresas do escopo que têm conta cadastrada
  const empresas = controle.companies
    .map((e) => ({ ...e, contas: controle.accounts.filter((a) => a.companyId === e.id) }))
    .filter((e) => e.contas.length > 0);
  const ids = empresas.map((e) => e.id);
  const marcas = await prisma.closeTick.findMany({
    where: { month: { in: meses }, companyId: { in: ids } },
    select: { stepId: true, companyId: true, month: true, createdAt: true, user: { select: { name: true, email: true } } },
  });
  const marcaDe = new Map(marcas.map((t) => [`${t.stepId}|${t.companyId}|${t.month}`, t]));
  const hoje = diaEmBrasilia();

  const saida: MesDoCalendario[] = [];
  for (const mes of meses) {
    // cobranças Meta do mês (mesma regra e escopo do Fechamento), contadas por empresa
    const cobrancas = await prisma.transaction.findMany({
      where: await ondeCobrancasDoMes(user, mes),
      select: { metaRef: true, hasReceipt: true, account: { select: { companyId: true, bank: true } } },
    });
    const metaDe = new Map<string, { total: number; revolut: number; revolutSemCodigo: number; semPdf: number; comPdf: number }>();
    for (const c of cobrancas) {
      const m = metaDe.get(c.account.companyId) ?? { total: 0, revolut: 0, revolutSemCodigo: 0, semPdf: 0, comPdf: 0 };
      m.total++;
      if (c.hasReceipt) m.comPdf++;
      else if (c.metaRef) m.semPdf++;
      if (c.account.bank === "Revolut") {
        m.revolut++;
        if (!c.hasReceipt && !c.metaRef) m.revolutSemCodigo++;
      }
      metaDe.set(c.account.companyId, m);
    }

    const passosDoMes: PassoDoMes[] = passos.map((p) => ({ id: p.id, name: p.name, auto: p.auto, info: p.info, dueDay: p.dueDay, vence: vencimento(mes, p.dueDay) }));
    let atrasados = 0;
    const linhas = empresas.map((e) => {
      const r = resumoDoMes(e.contas, controle.months, mes);
      const meta = metaDe.get(e.id) ?? { total: 0, revolut: 0, revolutSemCodigo: 0, semPdf: 0, comPdf: 0 };
      const celulas: Record<string, Celula> = {};
      for (const p of passosDoMes) {
        let c: Celula;
        switch (p.auto as PassoAutomatico | null) {
          case "importacao":
            c = { aplica: r.contas > 0, feito: r.contas > 0 && r.importadas === r.contas, atrasado: false, detalhe: r.contas ? `${r.importadas} de ${r.contas} conta${r.contas !== 1 ? "s" : ""}` : null };
            break;
          case "categorizacao":
            c = { aplica: r.total > 0, feito: r.total > 0 && r.pend === 0, atrasado: false, detalhe: r.total ? (r.pend ? `${r.pend} sem categoria` : `${r.total} categorizados`) : null };
            break;
          case "codigos_meta":
            c = { aplica: meta.revolut > 0, feito: meta.revolut > 0 && meta.revolutSemCodigo === 0, atrasado: false, detalhe: meta.revolut ? (meta.revolutSemCodigo ? `${meta.revolutSemCodigo} sem código` : `${meta.revolut} com código`) : null };
            break;
          case "pdfs_meta":
            c = { aplica: meta.total > 0, feito: meta.total > 0 && meta.semPdf === 0, atrasado: false, detalhe: meta.total ? (meta.semPdf ? `${meta.semPdf} sem PDF` : `${meta.comPdf} com PDF`) : null };
            break;
          default: {
            // manual: vale pra todas as empresas; feito = alguém marcou
            const t = marcaDe.get(`${p.id}|${e.id}|${mes}`);
            const detalhe = p.info === "comprovantes" ? (r.total ? `${r.comComprovante} de ${r.total} com comprovante` : "sem lançamentos") : null;
            c = { aplica: true, feito: !!t, atrasado: false, detalhe, marcadoPor: t ? (t.user?.name || t.user?.email || null) : null, marcadoEm: t ? t.createdAt.toISOString() : null };
          }
        }
        c.atrasado = c.aplica && !c.feito && hoje > p.vence;
        if (c.atrasado) atrasados++;
        celulas[p.id] = c;
      }
      return { id: e.id, name: e.name, color: e.color, celulas };
    });
    saida.push({ mes, passos: passosDoMes, empresas: linhas, atrasados });
  }
  return saida;
}

// Contador do menu: soma dos atrasados de todos os meses do calendário. Guardado 60 s por usuário (o menu pergunta a
// cada troca de página); marcar/desmarcar/mudar passo limpa tudo.
const cache = new Map<string, { valor: number; ate: number }>();
export function limparCacheDoCalendario() {
  cache.clear();
}
export async function atrasadosDoUsuario(user: AppUser): Promise<number> {
  const c = cache.get(user.id);
  if (c && c.ate > Date.now()) return c.valor;
  const valor = (await calendario(user, mesesDoCalendario())).reduce((s, m) => s + m.atrasados, 0);
  cache.set(user.id, { valor, ate: Date.now() + 60_000 });
  return valor;
}

"use client";

import { useEffect, useRef, useState } from "react";
import { INICIO_DOS_FECHAMENTOS, type EstadoImp } from "@/lib/mesFechado";
import { textoDoArquivo } from "@/lib/textoDoArquivo";

/**
 * Painel de UMA conta no Controle de importação (decisão do dono em 2026-11-12: "todas as opções de
 * importação devem ficar nessa tela. Pra todas as contas com todas as opções de importação de cada uma. De
 * modo que o usuário possa clicar na conta e importar só ela"). Mostra o mês escolhido (o que cobre, o que
 * falta categorizar) e, embaixo, só as opções que valem pro banco da conta:
 *  - API (Mercury, Wise, Revolut, BTG): escolhe a sub-conta na 1ª vez (depois fica fixa) e sincroniza "desde";
 *    Mercury: padrão = TODAS as sub-contas numa conta só (checking, savings, cartão), com a lista de quais são;
 *  - OFX (BTG, XP, Itaú). O CSV da Revolut (código Facebk e cartão) é do Fechamento Meta, passo 2 — aqui só
 *    o link pra lá (decisão do dono em 2026-11-12);
 *  - arquivo sem período (planilha Husky, Dolafy, CSV do Payoneer, CSV genérico): importa e PERGUNTA o período que o arquivo
 *    cobre, já preenchido com os meses inteiros das datas lidas — só a confirmação grava a cobertura;
 *  - "Sem movimentação" (dono, 2026-11-13): mês que acabou, sem importação ou importado só em parte, sem
 *    lançamento nos dias que faltam → alguém confere e marca (fica quem e quando; dá pra desfazer).
 */

export type MesDaConta = { imp: EstadoImp; pedacos?: Array<{ de: string; ate: string }>; total: number; semCategoria: number; comComprovante: number };
export type ContaDoControle = {
  id: string; name: string; bank: string; currency: string; companyId: string;
  fonte: string | null; configurada: boolean; extracao: string | null; contaBanco: string | null;
  nuncaImportada: boolean; cobertaAte: string | null;
  ultimaImportacao: { quando: string; quem: string | null; fonte: string; arquivo: string | null } | null;
  meses: Record<string, MesDaConta>;
};
type Importacao = { de: string; ate: string; fonte: string; quando: string; quem: string | null; arquivo: string | null };
type Extracao = { id: string | null; rotulo: string; extra?: Record<string, unknown> };

export const BANCOS_API = ["Mercury", "Wise", "Revolut", "BTG"];
export const BANCOS_OFX = ["BTG", "XP", "Itaú"];
const MESES_LONGOS = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];
const br = (iso: string) => iso.slice(0, 10).split("-").reverse().join("/");
const ultimoDia = (ateIso: string) => br(new Date(new Date(ateIso).getTime() - 1).toISOString());
const MESES_CURTOS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
/** "2025-01" → "jan/25". */
const curto = (m: string) => `${MESES_CURTOS[+m.slice(5, 7) - 1]}/${m.slice(2, 4)}`;
/** Mês anterior: "2026-02" → "2026-01". */
const mesAntes = (m: string) => new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7) - 2, 1)).toISOString().slice(0, 7);
const FONTE: Record<string, string> = { api: "Sync da API", ofx: "OFX", arquivo: "Arquivo", manual: "Sem movimentação" };

/** Como a conta aparece: banco e moeda, o nome só quando diz algo além da empresa, e o nº da conta do OFX. */
export function rotuloDaConta(c: ContaDoControle, nomeEmpresa: string): { titulo: string; detalhe: string | null } {
  // "Click Ads LLC · Mercury Checking ••5748" → "Mercury Checking ••5748" (o nome da empresa já está na linha de cima)
  const empresa = nomeEmpresa.trim().toLowerCase();
  let nome = c.name.trim();
  if (empresa && nome.toLowerCase().startsWith(empresa)) nome = nome.slice(empresa.length).replace(/^[\s·:|–—-]+/, "").trim();
  const repete = !nome || nome.toLowerCase() === c.bank.toLowerCase();
  const partes = [repete ? null : nome, c.contaBanco ? `conta ${c.contaBanco}` : null].filter(Boolean);
  return { titulo: `${c.bank} ${c.currency}`, detalhe: partes.length ? partes.join(" · ") : null };
}

export function dicaImp(m: MesDaConta) {
  switch (m.imp) {
    case "completo": return m.total ? "importado por inteiro" : "importado por inteiro · sem movimentação";
    case "parcial": return `importado só em parte: ${(m.pedacos ?? []).map((p) => `${br(p.de)}–${ultimoDia(p.ate)}`).join(", ")}`;
    case "sem_comprovacao": return "tem lançamentos, mas nenhuma importação registrada cobre o mês";
    case "faltando": return "nada importado neste mês";
    default: return "a conta ainda não tinha dados neste mês";
  }
}

const btn = "h-8 px-3 rounded-lg border border-[#e8eaed] bg-white text-[13px] font-medium text-[#374151] hover:bg-[#f9fafb] disabled:opacity-50 shrink-0";
const linha = "flex flex-wrap items-center gap-2 py-2.5 border-t border-[#f3f4f6]";
const caixa = "h-8 rounded-lg border border-[#e8eaed] px-2 text-[13px] bg-white";

async function json(r: Promise<Response>) {
  try {
    const res = await r;
    const j = await res.json().catch(() => ({}));
    return res.ok ? j : { error: j.error ?? `erro ${res.status}` };
  } catch { return { error: "sem resposta do servidor (se demorou muito, recarregue daqui a pouco pra ver o que entrou)" }; }
}

export function PainelDaConta({ conta, irmas, empresa, mes, onFechar, onImportou }: {
  conta: ContaDoControle; irmas: ContaDoControle[]; empresa: string; mes: string; onFechar: () => void; onImportou: () => void;
}) {
  const { titulo, detalhe } = rotuloDaConta(conta, empresa);
  const m = conta.meses[mes];
  const [importacoes, setImportacoes] = useState<Importacao[] | null>(null);
  const [aviso, setAviso] = useState<{ ok: boolean; texto: string } | null>(null);
  const avisar = (ok: boolean, texto: string) => setAviso({ ok, texto });
  const recarregar = () => {
    onImportou();
    fetch(`/api/coverage/detalhe?accountId=${conta.id}&mes=${mes}`).then((x) => x.json()).then((r) => setImportacoes(r.importacoes ?? [])).catch(() => {});
  };
  useEffect(() => {
    let vivo = true;
    fetch(`/api/coverage/detalhe?accountId=${conta.id}&mes=${mes}`).then((x) => x.json()).then((r) => { if (vivo) setImportacoes(r.importacoes ?? []); }).catch(() => { if (vivo) setImportacoes([]); });
    return () => { vivo = false; };
  }, [conta.id, mes]);

  // "sem movimentação": mês que já acabou (o último da lista é o atual), sem importação, importado só em parte, ou
  // de antes do 1º dado da conta. Antes do 1º dado marca o TRECHO todo até ele (dono, 2026-11-13: jan/25 de uma
  // conta que só tem dado em fev/26 — marcar só jan/25 faria fev/25…jan/26 contarem como faltando)
  const ordem = Object.keys(conta.meses).sort();
  const mesAtual = ordem.at(-1) ?? mes;
  const podeMarcar = !!m && mes < mesAtual && (m.imp === "faltando" || m.imp === "parcial" || m.imp === "antes");
  const primeiroComDado = m?.imp === "antes" ? ordem.find((x) => x > mes && conta.meses[x].imp !== "antes") : undefined;
  const ateMarcar = m?.imp !== "antes" ? mes : primeiroComDado ? mesAntes(primeiroComDado) : ordem.filter((x) => x < mesAtual).at(-1) ?? mes;
  const [marcando, setMarcando] = useState(false);
  async function semMovimento(metodo: "POST" | "DELETE") {
    setMarcando(true);
    const corpo = metodo === "POST" ? { accountId: conta.id, mes, ate: ateMarcar } : { accountId: conta.id, mes };
    const r = await json(fetch("/api/coverage/sem-movimento", { method: metodo, headers: { "Content-Type": "application/json" }, body: JSON.stringify(corpo) }));
    setMarcando(false);
    if (r.error) return avisar(false, `Sem movimentação: ${r.error}`);
    const n = Array.isArray(r.meses) ? r.meses.length : 1;
    avisar(true, metodo === "DELETE" ? "Marcação desfeita." : n > 1 ? `Marcado: sem movimentação em ${n} meses (${curto(mes)} a ${curto(ateMarcar)}).` : "Marcado: sem movimentação nos dias que nenhuma importação cobre.");
    recarregar();
  }

  const temApi = BANCOS_API.includes(conta.bank);
  const temOfx = BANCOS_OFX.includes(conta.bank);
  // sub-contas que o banco enxerga — lidas UMA vez (o sync e o quadro de sub-contas usam a mesma lista)
  const [extracoes, setExtracoes] = useState<Extracao[] | null>(null);
  const [erroLista, setErroLista] = useState<string | null>(null);
  useEffect(() => {
    if (!BANCOS_API.includes(conta.bank)) return;
    let vivo = true;
    listarExtracoes(conta, empresa).then((r) => { if (!vivo) return; if (Array.isArray(r)) setExtracoes(r); else setErroLista(r.error); });
    return () => { vivo = false; };
  }, [conta, empresa]);
  const arquivo = conta.bank === "Husky" ? "husky" : conta.bank === "Dolafy" ? "dolafy" : conta.bank === "Payoneer" ? "payoneer" : !temApi && !temOfx ? "csv" : null;

  return (
    <div className="fixed inset-0 bg-black/20 flex items-stretch md:items-center justify-center z-50 p-0 md:p-4" onClick={onFechar}>
      {/* celular: o painel ocupa a tela toda (dono, 2026-12-03); computador: janela no meio, como sempre */}
      <div className="bg-white md:rounded-2xl md:border border-[#e8eaed] shadow-xl max-w-xl w-full h-full md:h-auto md:max-h-[90vh] overflow-auto p-4 md:p-5 space-y-4" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="text-[16px] font-bold text-[#1a202c]">{titulo}{detalhe && <span className="font-normal text-[#6b7280]"> · {detalhe}</span>}</h2>
            <p className="text-[12.5px] text-[#6b7280]">{empresa}{conta.fonte ? ` · ${FONTE[conta.fonte] ?? conta.fonte}` : ""}{conta.cobertaAte ? ` · importada até ${br(conta.cobertaAte)}` : ""}</p>
          </div>
          <button className="text-[#9ca3af] hover:text-[#374151]" onClick={onFechar} aria-label="Fechar">✕</button>
        </div>

        {m && (
          <div className="rounded-xl bg-[#f8fafc] px-4 py-3 text-[13px] space-y-1">
            <div className="text-[12px] text-[#6b7280]">{MESES_LONGOS[+mes.slice(5, 7) - 1]} {mes.slice(0, 4)}</div>
            <div>
              <span className={m.imp === "completo" ? "text-emerald-700" : m.imp === "parcial" ? "text-amber-700" : m.imp === "antes" ? "text-[#6b7280]" : "text-red-600"}>{dicaImp(m)}</span>
              {m.total > 0 && <span className="text-[#374151]"> · {m.total} lançamento(s) · {m.total - m.semCategoria} categorizado(s) · <span className={m.semCategoria ? "text-amber-700" : "text-emerald-700"}>{m.semCategoria} pendente(s)</span> · {m.comComprovante} com comprovante</span>}
            </div>
            {!importacoes ? <div className="text-[12px] text-[#9ca3af]">carregando…</div>
              : importacoes.length === 0 ? <div className="text-[12px] text-[#9ca3af]">Nenhuma importação cobre este mês.</div>
              : importacoes.map((i, k) => i.fonte === "manual" ? (
                  <div key={k} className="text-[12px] text-[#6b7280]">
                    Marcado sem movimentação{m.imp === "completo" && importacoes.length > 1 ? " nos dias que as importações não cobrem" : ""} · em {br(i.quando)}{i.quem ? ` por ${i.quem}` : ""}
                    {" · "}<button className="underline hover:text-[#374151] disabled:opacity-50" onClick={() => semMovimento("DELETE")} disabled={marcando}>desfazer</button>
                  </div>
                ) : (
                  <div key={k} className="text-[12px] text-[#6b7280]">
                    {FONTE[i.fonte] ?? i.fonte} · cobre {br(i.de)} a {ultimoDia(i.ate)} · em {br(i.quando)}{i.quem ? ` por ${i.quem}` : ""}{i.arquivo ? ` · ${i.arquivo}` : ""}
                  </div>
                ))}
            {podeMarcar && (
              <div className="flex flex-wrap items-center gap-2 pt-1.5">
                <span className="flex-1 min-w-[200px] text-[12px] text-[#6b7280]">
                  {m.imp === "parcial" ? "Os outros dias do mês não tiveram movimento? Confira no banco e marque."
                    : m.imp === "antes" ? (ateMarcar === mes ? "A conta não teve movimento neste mês? Confira no banco e marque."
                      : primeiroComDado ? `A conta não tem lançamento nenhum antes de ${curto(primeiroComDado)}. Não teve movimento de ${curto(mes)} a ${curto(ateMarcar)}? Confira no banco e marque o trecho todo.`
                      : `A conta nunca teve lançamento. Não teve movimento de ${curto(mes)} a ${curto(ateMarcar)}? Confira no banco e marque o trecho todo.`)
                    : "A conta não teve movimento neste mês? Confira no banco e marque."} Fica registrado quem marcou e quando.
                </span>
                <button className={btn} onClick={() => semMovimento("POST")} disabled={marcando}>{marcando ? "Marcando…" : m.imp === "parcial" ? "Marcar o resto sem movimentação" : ateMarcar !== mes ? `Marcar sem movimentação de ${curto(mes)} a ${curto(ateMarcar)}` : "Marcar sem movimentação"}</button>
              </div>
            )}
            {(m.total > 0 || m.imp === "completo" || m.imp === "parcial") && (
              <div className="pt-1.5"><ApagarMes key={`${conta.id}-${mes}`} conta={conta} mes={mes} avisar={avisar} depois={recarregar} /></div>
            )}
          </div>
        )}

        <div>
          <h3 className="text-[11px] uppercase tracking-wider font-semibold text-[#9ca3af] mb-1">Importar esta conta</h3>
          {temApi && <OpcaoApi key={conta.id} conta={conta} extracoes={extracoes} erroLista={erroLista} avisar={avisar} depois={recarregar} />}
          {conta.bank === "Mercury" && <SubContasMercury conta={conta} irmas={irmas} extracoes={extracoes} />}
          {temOfx && <OpcaoOfx conta={conta} avisar={avisar} depois={recarregar} />}
          {conta.bank === "Revolut" && (
            <div className={linha}>
              <span className="text-[13px] text-[#374151] flex-1">CSV da Revolut <span className="text-[#9ca3af]">· código Facebk e cartão das cobranças Meta</span></span>
              <a href="/fechamento" className={btn}>Subir no Fechamento Meta</a>
            </div>
          )}
          {arquivo && <OpcaoArquivo conta={conta} kind={arquivo} avisar={avisar} depois={recarregar} />}
          {conta.bank === "BTG" && <p className="text-[11.5px] text-[#9ca3af] pt-1">Cada conta usa uma fonte só: API do BTG ou OFX — a que você usar primeiro.</p>}
        </div>

        {aviso && <div className={`rounded-lg px-3 py-2 text-[12.5px] ${aviso.ok ? "bg-emerald-50 text-emerald-800" : "bg-red-50 text-red-700"}`}>{aviso.texto}</div>}
        <p className="text-[11.5px] text-[#9ca3af]">Token do banco e conexão (Revolut, BTG) ficam em Contas.</p>
      </div>
    </div>
  );
}

type Opcao = { avisar: (ok: boolean, texto: string) => void; depois: () => void };

type Previa = { lancamentos: number; categorizados: number; comFaturaMeta: number; comAnexo: number; marcaDeImportado: boolean };

/**
 * Apagar a importação da conta no mês (dono, 2026-11-13: "substituir alguma importação no mês, por erro no
 * extrato") — primeiro mostra o que vai junto (prévia do servidor), só apaga no 2º clique; depois, importar de novo.
 */
function ApagarMes({ conta, mes, avisar, depois }: Opcao & { conta: ContaDoControle; mes: string }) {
  const [previa, setPrevia] = useState<Previa | null>(null);
  const [ocupado, setOcupado] = useState(false);
  async function abrir() {
    setOcupado(true);
    const r = await json(fetch(`/api/coverage/apagar-mes?accountId=${encodeURIComponent(conta.id)}&mes=${mes}`));
    setOcupado(false);
    if (r.error) return avisar(false, `Apagar: ${r.error}`);
    setPrevia(r);
  }
  async function apagar() {
    if (!previa) return;
    setOcupado(true);
    const r = await json(fetch("/api/coverage/apagar-mes", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ accountId: conta.id, mes, esperado: previa.lancamentos }) }));
    setOcupado(false);
    if (r.error) { setPrevia(null); return avisar(false, `Apagar: ${r.error}`); }
    setPrevia(null);
    avisar(true, `Importação de ${curto(mes)} apagada: ${previa.lancamentos} lançamento(s) a menos. Agora é só importar o extrato certo.`);
    depois();
  }
  if (!previa) {
    return <button className="text-[12px] text-red-600 hover:underline disabled:opacity-50" onClick={abrir} disabled={ocupado}>{ocupado ? "Conferindo…" : `Apagar a importação de ${curto(mes)}…`}</button>;
  }
  return (
    <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[12.5px] text-red-900 space-y-1">
      <div className="font-medium">Vai apagar:</div>
      <ul className="list-disc pl-5 space-y-0.5">
        <li>{previa.lancamentos} lançamento(s) desta conta em {curto(mes)}</li>
        {previa.categorizados > 0 && <li><strong>{previa.categorizados} já categorizado(s)</strong> — a categorização some e precisa ser refeita</li>}
        {previa.comFaturaMeta > 0 && <li>{previa.comFaturaMeta} com fatura Meta — o PDF fica e volta a casar quando reimportar</li>}
        {previa.comAnexo > 0 && <li><strong>{previa.comAnexo} com anexo</strong> — o anexo sai junto</li>}
        {previa.marcaDeImportado && <li>a marca de &quot;importado&quot; de {curto(mes)} (os outros meses ficam como estão)</li>}
      </ul>
      <div className="flex flex-wrap gap-2 pt-1">
        <button className={btn} onClick={() => setPrevia(null)} disabled={ocupado}>Cancelar</button>
        <button className="h-8 px-3 rounded-lg bg-red-600 text-white text-[13px] font-medium hover:bg-red-700 disabled:opacity-50" onClick={apagar} disabled={ocupado}>
          {ocupado ? "Apagando…" : previa.lancamentos ? `Apagar ${previa.lancamentos} lançamento(s)` : "Apagar a marca de importado"}
        </button>
      </div>
    </div>
  );
}

/** Sub-contas (extrações) que o banco enxerga: Mercury (checking/savings/crédito), Wise (perfis), Revolut (contas, ou todas), BTG (contas). */
async function listarExtracoes(conta: ContaDoControle, empresa: string): Promise<Extracao[] | { error: string }> {
  const empresaMin = empresa.toLowerCase();
  if (conta.bank === "Mercury") {
    const l = await json(fetch(`/api/sync/mercury/accounts?accountId=${conta.id}`));
    if (!Array.isArray(l)) return { error: l.error ?? "a Mercury não listou as sub-contas" };
    const daEmpresa = l.filter((x: { legalBusinessName?: string; entity?: string }) => {
      const a = (x.legalBusinessName ?? "").toLowerCase(), b = (x.entity ?? "").toLowerCase();
      return a.includes(empresaMin) || empresaMin.includes(a) || b.includes(empresaMin) || empresaMin.includes(b);
    });
    return (daEmpresa.length ? daEmpresa : l).map((x: { id: string; name: string; kind?: string; entity?: string }) => ({ id: x.id, rotulo: `${x.kind === "credit" ? "Cartão de crédito · " : ""}${x.name}`, extra: { entity: x.entity, kind: x.kind } }));
  }
  if (conta.bank === "Wise") {
    const l = await json(fetch(`/api/sync/wise/accounts?accountId=${conta.id}`));
    return Array.isArray(l) ? l.map((p: { id: string; label: string }) => ({ id: String(p.id), rotulo: p.label })) : { error: l.error ?? "a Wise não listou os perfis" };
  }
  if (conta.bank === "Revolut") {
    const l = await json(fetch(`/api/revolut/accounts?accountId=${conta.id}`));
    if (!Array.isArray(l)) return { error: l.error ?? "a Revolut não listou as contas (conectada em Contas?)" };
    return [{ id: null, rotulo: "Todas as contas da Revolut" }, ...l.map((a: { id: string; name: string; currency: string }) => ({ id: a.id, rotulo: `${a.name} (${a.currency})` }))];
  }
  const l = await json(fetch(`/api/btg/contas?accountId=${conta.id}`));
  return Array.isArray(l) ? l.map((c: { accountId: string; numero?: string | null; number?: string | null }) => ({ id: c.accountId, rotulo: `Conta ${c.numero ?? c.number ?? c.accountId}` })) : { error: l.error ?? "o BTG não listou as contas (conectado em Contas?)" };
}

/**
 * Sincronizar pela API: na 1ª vez escolhe a sub-conta; depois que a conta recebeu dados ela fica FIXA (puxar
 * outra misturaria as duas) — aí não tem select: diz qual é (dono, 2026-11-12: "esse select não está
 * funcionando" — estava travado sem dizer por quê). Mercury: o padrão é "todas as sub-contas" numa conta só
 * ("não deveria ter que fazer três cadastros") e quem puxa uma sub-conta só pode AMPLIAR pra todas.
 */
const MERCURY_TODAS = "todas"; // = src/lib/sync/mercury.ts (o servidor confere)

function OpcaoApi({ conta, extracoes, erroLista, avisar, depois }: Opcao & { conta: ContaDoControle; extracoes: Extracao[] | null; erroLista: string | null }) {
  const mercury = conta.bank === "Mercury";
  const fixa = conta.configurada && !conta.nuncaImportada;
  const opcoes: Extracao[] | null = extracoes && mercury ? [{ id: MERCURY_TODAS, rotulo: "Todas as sub-contas (checking, savings, cartão)" }, ...extracoes] : extracoes;
  const [escolhidaManual, setEscolhida] = useState<string | null>(null);
  const padrao = conta.configurada ? conta.extracao ?? "" : mercury ? MERCURY_TODAS : extracoes?.length === 1 ? extracoes[0].id ?? "" : "";
  const escolhida = escolhidaManual ?? padrao;
  const [desde, setDesde] = useState(INICIO_DOS_FECHAMENTOS);
  const [rodando, setRodando] = useState(false);
  const nomeDaFixa = conta.extracao === MERCURY_TODAS ? "todas as sub-contas da Mercury"
    : opcoes?.find((e) => (e.id ?? "") === (conta.extracao ?? ""))?.rotulo ?? (conta.extracao ? `sub-conta …${conta.extracao.slice(-6)}` : "todas as contas");

  async function sincronizar(qual: string) {
    const ext = extracoes?.find((e) => (e.id ?? "") === qual);
    const from = `${desde}-01`;
    let corpo: Record<string, unknown>;
    let rota: string;
    if (mercury) {
      if (!qual) return avisar(false, "escolha a sub-conta da Mercury");
      rota = "/api/sync/mercury";
      corpo = { accountId: conta.id, mercuryAccountId: qual, from, entity: ext?.extra?.entity, kind: ext?.extra?.kind === "credit" ? "creditCard" : "account" };
    } else if (conta.bank === "Wise") {
      if (!qual) return avisar(false, "escolha o perfil da Wise");
      rota = "/api/sync/wise";
      corpo = { accountId: conta.id, profileId: qual, from };
    } else if (conta.bank === "Revolut") {
      rota = "/api/sync/revolut";
      corpo = { accountId: conta.id, revolutAccountId: qual || null, from };
    } else {
      rota = "/api/sync/btg";
      corpo = { accountId: conta.id, btgAccountId: qual || null, from };
    }
    setRodando(true);
    const r = await json(fetch(rota, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corpo) }));
    setRodando(false);
    if (r.error) return avisar(false, `Sincronizar: ${r.error}`);
    avisar(true, `Sincronizado desde ${desde.slice(5)}/${desde.slice(0, 4)}: ${r.imported ?? 0} lançamento(s) novo(s)${r.skipped != null ? ` · ${r.skipped} já existiam` : ""}${r.incompleto ? " · ⚠️ a leitura parou no meio — rode de novo" : ""}`);
    depois();
  }

  const podeAmpliar = mercury && fixa && conta.extracao !== MERCURY_TODAS;
  return (
    <div className={linha}>
      <span className="text-[13px] text-[#374151] w-full">Sincronizar pela API</span>
      {erroLista ? <span className="text-[12px] text-red-600 w-full">{erroLista}</span>
        : fixa ? (
          <span className="flex-1 min-w-[180px] text-[13px] text-[#374151]">
            puxa <strong className="font-medium">{opcoes || conta.extracao === MERCURY_TODAS ? nomeDaFixa : "…"}</strong>
            {!podeAmpliar && <span className="block text-[11.5px] text-[#9ca3af]">fixa nesta conta</span>}
          </span>
        ) : (
          <select className={`${caixa} flex-1 min-w-[180px]`} value={escolhida} disabled={!opcoes} onChange={(e) => setEscolhida(e.target.value)}>
            {!opcoes ? <option>carregando as sub-contas…</option> : (
              <>
                {!conta.configurada && !mercury && conta.bank !== "Revolut" && <option value="">escolha a sub-conta…</option>}
                {opcoes.map((e) => <option key={e.id ?? "todas"} value={e.id ?? ""}>{e.rotulo}</option>)}
              </>
            )}
          </select>
        )}
      <span className="text-[12px] text-[#6b7280]">desde</span>
      <input type="month" className={caixa} value={desde} min="2020-01" onChange={(e) => setDesde(e.target.value)} />
      <button className={btn} onClick={() => sincronizar(escolhida)} disabled={rodando || !!erroLista}>{rodando ? "Sincronizando…" : "Sincronizar"}</button>
      {podeAmpliar && (
        <div className="w-full flex items-center gap-2 rounded-lg bg-amber-50 px-3 py-2 text-[12.5px] text-amber-900">
          <span className="flex-1">Esta conta puxa só uma sub-conta. Dá pra puxar todas (checking, savings, cartão) aqui mesmo, sem cadastrar outras contas.</span>
          <button className={btn} onClick={() => sincronizar(MERCURY_TODAS)} disabled={rodando}>{rodando ? "Sincronizando…" : "Puxar todas as sub-contas"}</button>
        </div>
      )}
    </div>
  );
}

/** Mercury: as sub-contas que a chave enxerga (checking, savings, cartão) e se esta conta (ou outra daqui) puxa cada uma. */
function SubContasMercury({ conta, irmas, extracoes }: { conta: ContaDoControle; irmas: ContaDoControle[]; extracoes: Extracao[] | null }) {
  if (!extracoes || extracoes.length < 2) return null;
  const todas = conta.extracao === MERCURY_TODAS;
  const destino = (id: string | null) =>
    todas || (id && id === conta.extracao) ? "esta conta" : irmas.find((c) => c.extracao === id || c.extracao === MERCURY_TODAS) ? "outra conta daqui" : null;
  return (
    <div className="py-2.5 border-t border-[#f3f4f6] text-[13px]">
      <div className="text-[#374151] mb-1">Sub-contas desta chave na Mercury</div>
      <div className="space-y-0.5">
        {extracoes.map((e) => {
          const d = destino(e.id);
          return (
            <div key={e.id ?? "x"} className="flex justify-between gap-3 text-[12.5px]">
              <span className="text-[#4b5563]">{e.rotulo}</span>
              <span className={d ? "text-emerald-700" : "text-amber-700"}>{d ? `puxada por ${d}` : "não puxada"}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function Arquivo({ rotulo, accept, aoEscolher, ocupado }: { rotulo: string; accept: string; aoEscolher: (f: File) => void; ocupado: boolean }) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <>
      <input ref={ref} type="file" accept={accept} className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) aoEscolher(f); e.target.value = ""; }} />
      <button className={btn} onClick={() => ref.current?.click()} disabled={ocupado}>{ocupado ? "Importando…" : rotulo}</button>
    </>
  );
}

function OpcaoOfx({ conta, avisar, depois }: Opcao & { conta: ContaDoControle }) {
  const [ocupado, setOcupado] = useState(false);
  async function importar(f: File) {
    setOcupado(true);
    const r = await json(fetch(`/api/import/ofx?accountId=${encodeURIComponent(conta.id)}`, {
      method: "POST", headers: { "Content-Type": "application/x-ofx", "x-filename": encodeURIComponent(f.name) }, body: await textoDoArquivo(f),
    }));
    setOcupado(false);
    if (r.error) return avisar(false, `OFX: ${r.error}`);
    avisar(true, `OFX ${f.name}: ${r.gravados} lançamento(s) novo(s) · ${r.jaExistiam} já existiam${r.linhasDeSaldoIgnoradas ? ` · ${r.linhasDeSaldoIgnoradas} linha(s) de saldo ignorada(s)` : ""} · conta do arquivo ${r.contaBanco}`);
    depois();
  }
  return (
    <div className={linha}>
      <span className="text-[13px] text-[#374151] flex-1">Extrato OFX <span className="text-[#9ca3af]">· o período do arquivo conta como importado</span></span>
      <Arquivo rotulo="Importar OFX" accept=".ofx,application/x-ofx" aoEscolher={importar} ocupado={ocupado} />
    </div>
  );
}

/** Arquivo sem período dentro: importa, depois pergunta "cobre de … a …?" (só a confirmação grava a cobertura). */
function OpcaoArquivo({ conta, kind, avisar, depois }: Opcao & { conta: ContaDoControle; kind: "husky" | "dolafy" | "payoneer" | "csv" }) {
  const [ocupado, setOcupado] = useState(false);
  const [pendente, setPendente] = useState<{ importLogId: string; de: string; ate: string } | null>(null);
  const cfg = {
    husky: { titulo: "Extrato da Husky (planilha XLS ou CSV)", rota: "/api/transactions/import/husky", accept: ".xls,.xlsx,.csv,text/csv" },
    dolafy: { titulo: "Extrato da Dolafy (CSV)", rota: "/api/transactions/import/dolafy", accept: ".csv,text/csv" },
    payoneer: { titulo: "Extrato do Payoneer (CSV)", rota: "/api/transactions/import/payoneer", accept: ".csv,text/csv" },
    csv: { titulo: "Planilha CSV (data, descrição, valor)", rota: "/api/transactions/import", accept: ".csv,text/csv" },
  }[kind];
  async function importar(f: File) {
    setOcupado(true);
    const fd = new FormData();
    fd.append("file", f);
    fd.append("accountId", conta.id);
    const r = await json(fetch(cfg.rota, { method: "POST", body: fd }));
    setOcupado(false);
    if (r.error) return avisar(false, `${cfg.titulo}: ${r.error}`);
    avisar(true, `${f.name}: ${r.imported ?? 0} lançamento(s) novo(s)${r.skipped != null ? ` · ${r.skipped} já existiam` : ""}${r.naoConcluidos ? ` · ${r.naoConcluidos} não concluído(s) ficaram de fora` : ""}${r.invalidos ? ` · ⚠️ ${r.invalidos} linha(s) ilegível(is) ficaram de fora` : ""}${r.quebrasDeSaldo ? ` · ⚠️ o saldo do arquivo não fecha em ${r.quebrasDeSaldo} ponto(s) — falta lançamento no arquivo` : r.quebrasDeSaldo === 0 ? " · saldo do arquivo confere" : ""}. Confirme o período que o arquivo cobre.`);
    if (r.importLogId && r.periodo) setPendente({ importLogId: r.importLogId, de: r.periodo.de, ate: r.periodo.ate });
    depois();
  }
  async function confirmar() {
    if (!pendente) return;
    const r = await json(fetch("/api/coverage/periodo", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ accountId: conta.id, ...pendente }) }));
    if (r.error) return avisar(false, `Período: ${r.error}`);
    avisar(true, `Período ${br(pendente.de)} a ${br(pendente.ate)} marcado como importado.`);
    setPendente(null);
    depois();
  }
  return (
    <div className={linha}>
      <span className="text-[13px] text-[#374151] flex-1">{cfg.titulo}</span>
      <Arquivo rotulo="Importar arquivo" accept={cfg.accept} aoEscolher={importar} ocupado={ocupado} />
      {pendente && (
        <div className="w-full flex flex-wrap items-center gap-2 rounded-lg bg-amber-50 px-3 py-2 text-[12.5px] text-amber-900">
          <span>Este arquivo cobre de</span>
          <input type="date" className={caixa} value={pendente.de} onChange={(e) => setPendente({ ...pendente, de: e.target.value })} />
          <span>a</span>
          <input type="date" className={caixa} value={pendente.ate} onChange={(e) => setPendente({ ...pendente, ate: e.target.value })} />
          <button className={btn} onClick={confirmar}>Confirmar período</button>
          <span className="w-full text-[11.5px] text-amber-800">Sem confirmar, os lançamentos ficam, mas o mês não conta como importado.</span>
        </div>
      )}
    </div>
  );
}

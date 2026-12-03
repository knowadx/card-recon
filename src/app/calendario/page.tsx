"use client";

import { useCallback, useEffect, useState } from "react";
import type { Celula, PassoDoMes } from "@/lib/calendario";

/**
 * Calendário de fechamento (dono, 2026-12-03, decisões uma a uma): uma grade EMPRESA × PASSO do fechamento do mês,
 * cada passo com o dia do mês seguinte em que vence. Os passos automáticos se marcam sozinhos pelos mesmos dados do
 * Control e do Fechamento Meta; os manuais um admin marca (fica quem e quando) e pode desfazer. Vermelho = atrasado.
 * O superadmin muda os dias, cria e tira passos manuais (painel no fim). Regras: src/lib/calendario.ts.
 */

type Empresa = { id: string; name: string; color: string; celulas: Record<string, Celula> };
type Dados = { meses: string[]; mes: string | null; podeEditarPassos: boolean; passos: PassoDoMes[]; empresas: Empresa[]; atrasados: number };

const MESES_LONGOS = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];
const nomeDoMes = (m: string) => `${MESES_LONGOS[Number(m.slice(5, 7)) - 1]}/${m.slice(0, 4)}`;
const diaMes = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
const quando = (iso: string) => new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

/** O que marca cada passo automático (aparece ao parar o mouse no nome do passo). */
const COMO_MARCA: Record<string, string> = {
  importacao: "Marca sozinho quando todas as contas da empresa estão importadas do dia 1 ao último dia do mês (o mesmo do Control).",
  codigos_meta: "Marca sozinho quando nenhuma cobrança Meta da Revolut está sem o código (passo 2 do Fechamento Meta).",
  pdfs_meta: "Marca sozinho quando nenhuma cobrança Meta com código está sem a fatura PDF (passo 3 do Fechamento Meta).",
  categorizacao: "Marca sozinho quando nenhum lançamento do mês está sem categoria (o mesmo do Control).",
};

const btn = "rounded-md border border-[#e8eaed] bg-white px-2.5 h-7 text-[12px] font-medium text-[#374151] hover:bg-[#f3f4f6] disabled:opacity-50";

async function pedir(url: string, method: string, json?: unknown): Promise<string | null> {
  const r = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: json === undefined ? undefined : JSON.stringify(json) }).catch(() => null);
  if (!r) return "sem resposta do servidor";
  if (r.ok) return null;
  const j = await r.json().catch(() => ({}));
  return j.error ?? `erro ${r.status}`;
}

export default function CalendarioPage() {
  const [dados, setDados] = useState<Dados | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState<string | null>(null);

  const aplicar = useCallback(({ ok, d }: { ok: boolean; d: Dados & { error?: string } }) => {
    if (!ok) { setErro(d.error ?? "erro ao carregar"); return; }
    setDados(d);
  }, []);
  const buscar = (mes?: string | null) => fetch(`/api/calendario${mes ? `?mes=${mes}` : ""}`).then((r) => r.json().catch(() => ({})).then((d) => ({ ok: r.ok, d })));
  const carregar = (mes?: string | null) => buscar(mes).then(aplicar);
  useEffect(() => { buscar().then(aplicar); }, [aplicar]);

  /** Depois de qualquer mudança: recarrega a grade e o selo vermelho do menu (soma de todos os meses). */
  async function depois(msg: string | null) {
    setAviso(msg);
    await carregar(dados?.mes);
    const a = await fetch("/api/calendario/atrasos").then((r) => (r.ok ? r.json() : null)).catch(() => null);
    if (typeof a?.atrasados === "number") window.dispatchEvent(new CustomEvent("calendario:atrasos", { detail: a.atrasados }));
  }

  async function marcar(passo: PassoDoMes, empresa: Empresa, feito: boolean) {
    if (!dados?.mes) return;
    setOcupado(`${passo.id}|${empresa.id}`);
    const e = await pedir("/api/calendario/marcar", feito ? "DELETE" : "POST", { stepId: passo.id, companyId: empresa.id, mes: dados.mes });
    setOcupado(null);
    await depois(e ? `❌ ${e}` : null);
  }

  if (erro) return <div className="p-8 text-[13px] text-[#6b7280]">{erro}</div>;
  if (!dados) {
    return (
      <div className="flex items-center justify-center h-screen bg-[#f8fafc]">
        <div className="w-5 h-5 border-2 border-[#00b9a5] border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  return (
    <div className="flex flex-col min-h-screen bg-[#f8fafc]">
      <div className="px-4 md:px-8 py-5 bg-white border-b border-[#e8eaed] flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-xl font-bold text-[#1a202c]">Calendário de fechamento</h1>
          <p className="text-[13px] text-[#6b7280] mt-0.5">Cada passo vence no dia indicado do mês seguinte. Os automáticos se marcam sozinhos pelos dados; os outros, um admin marca.</p>
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-[#6b7280]">
            <span><span className="text-emerald-600 font-semibold">✓</span> feito</span>
            <span><span className="inline-block w-2.5 h-2.5 rounded-sm bg-red-100 border border-red-300 align-middle" /> atrasado</span>
            <span><span className="inline-block w-2.5 h-2.5 rounded-sm bg-[#f3f4f6] border border-[#e5e7eb] align-middle" /> pendente</span>
            <span><span className="text-[#c0c4cc]">—</span> não se aplica à empresa neste mês</span>
          </div>
        </div>
        {dados.meses.length > 0 && (
          <div className="flex items-center gap-2">
            {dados.atrasados > 0 && <span className="rounded-md bg-red-50 text-red-600 font-medium px-2.5 py-0.5 text-[12px]">{dados.atrasados} atrasado{dados.atrasados !== 1 ? "s" : ""}</span>}
            <select className="h-8 rounded-lg border border-[#e8eaed] bg-white px-2 text-[13px]" value={dados.mes ?? ""} onChange={(e) => carregar(e.target.value)} aria-label="Mês do fechamento">
              {[...dados.meses].reverse().map((m) => <option key={m} value={m}>Fechamento de {nomeDoMes(m)}</option>)}
            </select>
          </div>
        )}
      </div>

      <div className="px-4 md:px-8 py-5 flex flex-col gap-5">
        {aviso && <div className="rounded-md bg-slate-900 px-3 py-2 text-sm text-white">{aviso}</div>}

        {dados.meses.length === 0 ? (
          <p className="text-[13px] text-[#6b7280]">O calendário começa no fechamento de Novembro/2026, que aparece a partir de 01/12/2026.</p>
        ) : dados.empresas.length === 0 ? (
          <p className="text-[13px] text-[#6b7280]">Nenhuma empresa com conta cadastrada no seu acesso.</p>
        ) : (
          <div className="rounded-xl border border-[#e8eaed] bg-white overflow-x-auto">
            <table className="w-full min-w-[860px] border-collapse text-[12.5px]">
              <thead>
                <tr className="border-b border-[#e8eaed]">
                  <th className="sticky left-0 z-10 bg-white text-left px-3 md:px-4 py-3 text-[11px] font-semibold text-[#9ca3af] uppercase tracking-wider w-28 md:w-44">Empresa</th>
                  {dados.passos.map((p) => (
                    <th key={p.id} className="px-2 py-3 text-left align-bottom font-normal" title={p.auto ? COMO_MARCA[p.auto] : "Um admin marca à mão."}>
                      <div className="text-[12.5px] font-semibold text-[#374151] leading-tight">{p.name}</div>
                      <div className="mt-0.5 text-[11px] text-[#6b7280]">vence {diaMes(p.vence)}{p.auto && <span className="ml-1.5 rounded bg-[#e6f7f5] text-[#007a6e] px-1 py-px text-[10px]">automático</span>}</div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {dados.empresas.map((e) => (
                  <tr key={e.id} className="border-b border-[#f3f4f6] last:border-0 align-top">
                    <td className="sticky left-0 z-10 bg-white px-3 md:px-4 py-2.5 font-medium text-[#374151] text-[11.5px] md:text-[12.5px] break-words shadow-[1px_0_0_#f3f4f6]">
                      <span className="inline-block w-2 h-2 rounded-full mr-2 align-middle" style={{ background: e.color }} />{e.name}
                    </td>
                    {dados.passos.map((p) => {
                      const c = e.celulas[p.id];
                      return <td key={p.id} className="px-1.5 py-1.5"><CelulaDoPasso c={c} manual={!p.auto} ocupado={ocupado === `${p.id}|${e.id}`} onMarcar={() => marcar(p, e, c.feito)} /></td>;
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {dados.podeEditarPassos && <PainelDosPassos passos={dados.passos} aoMudar={depois} />}
      </div>
    </div>
  );
}

function CelulaDoPasso({ c, manual, ocupado, onMarcar }: { c: Celula; manual: boolean; ocupado: boolean; onMarcar: () => void }) {
  if (!c.aplica) return <div className="px-2 py-1.5 text-[#c0c4cc]" title="não se aplica a esta empresa neste mês">—</div>;
  const cor = c.feito ? "bg-emerald-50 text-emerald-700" : c.atrasado ? "bg-red-50 text-red-600 ring-1 ring-red-200" : "bg-[#f3f4f6] text-[#6b7280]";
  return (
    <div className={`rounded-lg px-2 py-1.5 ${cor}`}>
      <div className="font-medium">{c.feito ? "✓ feito" : c.atrasado ? "atrasado" : "pendente"}</div>
      {c.detalhe && <div className="text-[11.5px] opacity-90">{c.detalhe}</div>}
      {manual && c.feito && c.marcadoEm && <div className="text-[11px] opacity-80">{c.marcadoPor ?? "alguém"} · {quando(c.marcadoEm)}</div>}
      {manual && (
        <button className={`mt-1 ${c.feito ? "text-[11px] underline opacity-80 hover:opacity-100" : btn}`} disabled={ocupado} onClick={onMarcar}>
          {ocupado ? "…" : c.feito ? "desfazer" : "Marcar feito"}
        </button>
      )}
    </div>
  );
}

/** Só o superadmin: mudar o dia de qualquer passo, o nome dos manuais, criar e tirar passo manual. */
function PainelDosPassos({ passos, aoMudar }: { passos: PassoDoMes[]; aoMudar: (msg: string | null) => Promise<void> }) {
  const [rascunho, setRascunho] = useState<Record<string, { name: string; dia: string }>>({});
  const [novoNome, setNovoNome] = useState("");
  const [novoDia, setNovoDia] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const input = "h-8 rounded-lg border border-[#e8eaed] px-2 text-[13px]";
  const valor = (p: PassoDoMes) => rascunho[p.id] ?? { name: p.name, dia: String(p.dueDay) };
  const mudar = (p: PassoDoMes, campo: "name" | "dia", v: string) => setRascunho((r) => ({ ...r, [p.id]: { ...valor(p), [campo]: v } }));

  /** Faz a mudança; deu certo = some o rascunho daquele passo (os outros que estão sendo editados ficam). */
  async function rodar(fazer: () => Promise<string | null>, ok: string, id?: string) {
    setOcupado(true);
    const e = await fazer();
    setOcupado(false);
    if (!e && id) setRascunho((r) => Object.fromEntries(Object.entries(r).filter(([k]) => k !== id)));
    await aoMudar(e ? `❌ ${e}` : `✅ ${ok}`);
  }
  const salvar = (p: PassoDoMes) => {
    const v = valor(p);
    const corpo: Record<string, unknown> = { id: p.id, dueDay: Number(v.dia) };
    if (!p.auto) corpo.name = v.name;
    return rodar(() => pedir("/api/calendario/passos", "PATCH", corpo), `Passo “${v.name}” salvo`, p.id);
  };
  const tirar = (p: PassoDoMes) => {
    if (!confirm(`Tirar o passo “${p.name}” do calendário? As marcações que já foram feitas ficam guardadas.`)) return;
    return rodar(() => pedir("/api/calendario/passos", "DELETE", { id: p.id }), `Passo “${p.name}” tirado do calendário`, p.id);
  };
  const criar = () => rodar(async () => {
    const e = await pedir("/api/calendario/passos", "POST", { name: novoNome, dueDay: Number(novoDia) });
    if (!e) { setNovoNome(""); setNovoDia(""); }
    return e;
  }, `Passo “${novoNome.trim()}” criado`);

  return (
    <section className="rounded-xl border border-[#e8eaed] bg-white p-4 flex flex-col gap-3">
      <div>
        <h2 className="font-semibold text-[#1a202c] text-[15px]">Passos do fechamento</h2>
        <p className="text-[12px] text-[#6b7280]">Só o superadmin vê e muda. Dia = dia do mês seguinte em que o passo vence (mês mais curto = o último dia). Os automáticos têm nome fixo e não saem da lista.</p>
      </div>
      <div className="flex flex-col gap-2">
        {passos.map((p) => {
          const v = valor(p);
          const mudou = v.name !== p.name || v.dia !== String(p.dueDay);
          return (
            <div key={p.id} className="flex flex-wrap items-center gap-2 text-[13px]">
              {p.auto
                ? <span className="w-full sm:w-64 font-medium text-[#374151]">{p.name} <span className="ml-1 rounded bg-[#e6f7f5] text-[#007a6e] px-1 py-px text-[10px] font-normal">automático</span></span>
                : <input className={`${input} w-full sm:w-64`} value={v.name} maxLength={80} onChange={(e) => mudar(p, "name", e.target.value)} aria-label="Nome do passo" />}
              <label className="flex items-center gap-1 text-[12px] text-[#6b7280]">dia
                <input className={`${input} w-16`} type="number" min={1} max={31} value={v.dia} onChange={(e) => mudar(p, "dia", e.target.value)} aria-label={`Dia do passo ${p.name}`} />
              </label>
              <button className={btn} disabled={!mudou || ocupado} onClick={() => salvar(p)}>Salvar</button>
              {!p.auto && <button className="text-[12px] text-red-600 hover:underline disabled:opacity-50" disabled={ocupado} onClick={() => tirar(p)}>tirar</button>}
            </div>
          );
        })}
      </div>
      <div className="flex flex-wrap items-center gap-2 border-t border-[#f3f4f6] pt-3 text-[13px]">
        <input className={`${input} w-full sm:w-64`} placeholder="Novo passo (marcado à mão)" value={novoNome} maxLength={80} onChange={(e) => setNovoNome(e.target.value)} />
        <label className="flex items-center gap-1 text-[12px] text-[#6b7280]">dia
          <input className={`${input} w-16`} type="number" min={1} max={31} value={novoDia} onChange={(e) => setNovoDia(e.target.value)} aria-label="Dia do novo passo" />
        </label>
        <button className={btn} disabled={!novoNome.trim() || !novoDia || ocupado} onClick={criar}>Adicionar</button>
      </div>
    </section>
  );
}

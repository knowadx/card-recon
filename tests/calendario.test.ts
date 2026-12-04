import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import * as calendarioRota from "@/app/api/calendario/route";
import * as marcar from "@/app/api/calendario/marcar/route";
import * as passos from "@/app/api/calendario/passos/route";
import * as atrasos from "@/app/api/calendario/atrasos/route";
import { limparCacheDoCalendario, mesesDoCalendario, vencimento } from "@/lib/calendario";
import { loginAs, req, resetRequest, seedTwoGroups } from "./helpers";

/**
 * Calendário de fechamento (decisões do dono em 2026-12-03). "Hoje" = 08/12/2026: o fechamento de novembro já
 * passou do dia 3 (importar, códigos Meta), do 5 (PDFs) e do 7 (categorizar); comprovantes (10) e contador (15) não.
 */
let s: Awaited<ReturnType<typeof seedTwoGroups>>;
let admin: { id: string; email: string };
let revolut: { id: string };
const d = (x: string) => new Date(x);

async function passosDaMigracao() {
  const sql = readFileSync("prisma/migrations/0012_calendario_de_fechamento/migration.sql", "utf8");
  const insert = sql.slice(sql.indexOf('INSERT INTO "CloseStep"')).trim();
  await prisma.$executeRawUnsafe(insert);
}

beforeEach(async () => {
  resetRequest();
  limparCacheDoCalendario();
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-08T12:00:00Z") });
  s = await seedTwoGroups();
  await passosDaMigracao();
  admin = await prisma.user.create({ data: { email: "adm-px@teste.com", role: "admin", name: "Admin Pixel" } });
  await prisma.membership.create({ data: { userId: admin.id, holdingId: s.holdings.pixel.id } });
  const cat = await prisma.category.create({ data: { type: "MANAGERIAL", name: "Custos" } });
  revolut = await prisma.account.create({ data: { companyId: s.companies.pixel.id, bank: "Revolut", currency: "EUR", name: "Revolut Pixel" } });
  // novembro inteiro importado nas duas contas da Pixel
  await prisma.importCoverage.createMany({ data: [
    { accountId: s.accounts.pixel.id, from: d("2026-11-01"), to: d("2026-12-01"), source: "api" },
    { accountId: revolut.id, from: d("2026-11-01"), to: d("2026-12-01"), source: "api" },
  ] });
  // um lançamento categorizado e um sem categoria; duas cobranças Meta na Revolut (uma com fatura, uma sem código)
  await prisma.transaction.create({ data: { accountId: s.accounts.pixel.id, date: d("2026-11-05"), description: "Fornecedor", amount: -10, currency: "USD", reference: "n1", splits: { create: { amount: -10, managerialCategoryId: cat.id } } } });
  await prisma.transaction.create({ data: { accountId: s.accounts.pixel.id, date: d("2026-11-06"), description: "Outro", amount: -5, currency: "USD", reference: "n2" } });
  await prisma.transaction.create({ data: { accountId: revolut.id, date: d("2026-11-10"), description: "Facebk *ABC", amount: -40, currency: "EUR", reference: "m1", isMetaCharge: true, metaRef: "ABC", hasReceipt: true, splits: { create: { amount: -40, managerialCategoryId: cat.id } } } });
  await prisma.transaction.create({ data: { accountId: revolut.id, date: d("2026-11-11"), description: "Facebk", amount: -30, currency: "EUR", reference: "m2", isMetaCharge: true, splits: { create: { amount: -30, managerialCategoryId: cat.id } } } });
});
afterEach(() => vi.useRealTimers());

const grade = async (mes?: string) => (await calendarioRota.GET(req(`/api/calendario${mes ? `?mes=${mes}` : ""}`))).json();
const celula = (g: { passos: Array<{ id: string; auto: string | null; name: string }>; empresas: Array<{ id: string; celulas: Record<string, unknown> }> }, empresa: string, passo: string) => {
  const p = g.passos.find((x) => x.auto === passo || x.name === passo)!;
  return g.empresas.find((e) => e.id === empresa)!.celulas[p.id] as Record<string, unknown>;
};
const corpo = (json: Record<string, unknown>, method: "POST" | "DELETE" | "PATCH") => req("/x", { method, json });

describe("datas do calendário", () => {
  it("vence no dia N do mês SEGUINTE (mês curto = último dia); meses = de nov/2026 até o mês anterior ao atual", () => {
    expect(vencimento("2026-11", 3)).toBe("2026-12-03");
    expect(vencimento("2026-11", 31)).toBe("2026-12-31");
    expect(vencimento("2027-01", 31)).toBe("2027-02-28");
    expect(vencimento("2026-12", 15)).toBe("2027-01-15");
    expect(mesesDoCalendario(d("2026-11-20T12:00:00Z"))).toEqual([]);
    expect(mesesDoCalendario(d("2026-12-01T12:00:00Z"))).toEqual(["2026-11"]);
    expect(mesesDoCalendario(d("2026-12-01T02:59:00Z"))).toEqual([]); // 30/11 23:59 em Brasília
    expect(mesesDoCalendario(d("2026-12-01T03:00:00Z"))).toEqual(["2026-11"]); // 01/12 00:00 em Brasília
    expect(mesesDoCalendario(d("2027-02-10T12:00:00Z"))).toEqual(["2026-11", "2026-12", "2027-01"]);
  });
});

describe("GET /api/calendario", () => {
  it("os 6 passos da lista aprovada, com vencimento; automáticos marcados pelos dados; atrasado = passou do dia e não está feito", async () => {
    loginAs(admin);
    const g = await grade();
    expect([g.meses, g.mes, g.podeEditarPassos]).toEqual([["2026-11"], "2026-11", false]);
    expect(g.passos.map((p: { name: string; vence: string }) => [p.name, p.vence])).toEqual([
      ["Importar todas as contas", "2026-12-03"], ["Meta: códigos Revolut", "2026-12-03"], ["Meta: faturas PDF", "2026-12-05"],
      ["Categorizar tudo", "2026-12-07"], ["Comprovantes", "2026-12-10"], ["Enviar ao contador", "2026-12-15"],
    ]);
    // o admin só vê a empresa do grupo dele
    expect(g.empresas.map((e: { id: string }) => e.id)).toEqual([s.companies.pixel.id]);
    const px = s.companies.pixel.id;
    expect(celula(g, px, "importacao")).toMatchObject({ aplica: true, feito: true, atrasado: false, detalhe: "2 de 2 contas" });
    expect(celula(g, px, "codigos_meta")).toMatchObject({ aplica: true, feito: false, atrasado: true, detalhe: "1 sem código" });
    expect(celula(g, px, "pdfs_meta")).toMatchObject({ aplica: true, feito: true, atrasado: false });
    expect(celula(g, px, "categorizacao")).toMatchObject({ aplica: true, feito: false, atrasado: true, detalhe: "1 sem categoria" });
    expect(celula(g, px, "Comprovantes")).toMatchObject({ aplica: true, feito: false, atrasado: false, detalhe: "1 de 4 com comprovante" });
    expect(celula(g, px, "Enviar ao contador")).toMatchObject({ aplica: true, feito: false, atrasado: false });
    expect(g.atrasados).toBe(2);
  });

  it("passo que não faz sentido na empresa = '—' (não aplica, não atrasa): sem Meta, sem lançamento", async () => {
    loginAs(s.users.root);
    const g = await grade();
    const outro = s.companies.outro.id; // só a conta Wise, com dado em out/2026 e nada em novembro
    expect(celula(g, outro, "importacao")).toMatchObject({ aplica: true, feito: false, atrasado: true, detalhe: "0 de 1 conta" });
    expect(celula(g, outro, "codigos_meta")).toMatchObject({ aplica: false, atrasado: false });
    expect(celula(g, outro, "pdfs_meta")).toMatchObject({ aplica: false, atrasado: false });
    expect(celula(g, outro, "categorizacao")).toMatchObject({ aplica: false, atrasado: false });
    expect(celula(g, outro, "Comprovantes")).toMatchObject({ aplica: true, detalhe: "sem lançamentos" });
  });

  it("cobrança Meta fora da Revolut: só o passo das faturas PDF vale; os códigos Revolut ficam '—'", async () => {
    await prisma.transaction.create({ data: { accountId: s.accounts.outro.id, date: d("2026-11-12"), description: "Meta Platforms", amount: -20, currency: "USD", reference: "w1", isMetaCharge: true, metaRef: "XYZ" } });
    loginAs(s.users.root);
    const g = await grade();
    expect(celula(g, s.companies.outro.id, "codigos_meta")).toMatchObject({ aplica: false, atrasado: false });
    expect(celula(g, s.companies.outro.id, "pdfs_meta")).toMatchObject({ aplica: true, feito: false, atrasado: true, detalhe: "1 sem PDF" });
  });

  it("importação pela metade (uma conta só até o dia 15) = não feita, atrasada", async () => {
    const wise = await prisma.account.create({ data: { companyId: s.companies.pixel.id, bank: "Wise", currency: "EUR", name: "Wise Pixel" } });
    await prisma.importCoverage.create({ data: { accountId: wise.id, from: d("2026-10-01"), to: d("2026-11-16"), source: "arquivo" } });
    loginAs(admin);
    expect(celula(await grade(), s.companies.pixel.id, "importacao")).toMatchObject({ aplica: true, feito: false, atrasado: true, detalhe: "2 de 3 contas" });
  });

  it("no próprio dia do vencimento ainda não é atrasado; vira à meia-noite de BRASÍLIA (não às 21h = meia-noite UTC)", async () => {
    loginAs(admin);
    vi.setSystemTime(new Date("2026-12-08T02:59:00Z")); // 07/12 23:59 em Brasília; categorizar vence dia 7
    expect(celula(await grade(), s.companies.pixel.id, "categorizacao")).toMatchObject({ feito: false, atrasado: false });
    vi.setSystemTime(new Date("2026-12-08T03:00:00Z")); // 08/12 00:00 em Brasília
    expect(celula(await grade(), s.companies.pixel.id, "categorizacao")).toMatchObject({ feito: false, atrasado: true });
  });

  it("membro não vê (403); o contador do menu: admin = os atrasados dele, membro = 0", async () => {
    loginAs(s.users.pixel);
    expect((await calendarioRota.GET(req("/api/calendario"))).status).toBe(403);
    expect(await (await atrasos.GET()).json()).toEqual({ atrasados: 0 });
    loginAs(admin);
    expect(await (await atrasos.GET()).json()).toEqual({ atrasados: 2 });
  });
});

describe("POST/DELETE /api/calendario/marcar (passos manuais)", () => {
  it("admin marca (fica quem e quando), não marca duas vezes, desfaz; o atraso do manual some ao marcar", async () => {
    vi.setSystemTime(new Date("2026-12-20T12:00:00Z")); // contador (dia 15) já atrasado
    loginAs(admin);
    const g0 = await grade("2026-11");
    const contador = g0.passos.find((p: { name: string }) => p.name === "Enviar ao contador").id;
    const px = s.companies.pixel.id;
    expect(celula(g0, px, "Enviar ao contador")).toMatchObject({ feito: false, atrasado: true });
    expect((await marcar.POST(corpo({ stepId: contador, companyId: px, mes: "2026-11" }, "POST"))).status).toBe(200);
    expect(celula(await grade("2026-11"), px, "Enviar ao contador")).toMatchObject({ feito: true, atrasado: false, marcadoPor: "Admin Pixel", marcadoEm: "2026-12-20T12:00:00.000Z" });
    expect((await marcar.POST(corpo({ stepId: contador, companyId: px, mes: "2026-11" }, "POST"))).status).toBe(409);
    expect((await marcar.DELETE(corpo({ stepId: contador, companyId: px, mes: "2026-11" }, "DELETE"))).status).toBe(200);
    expect((await marcar.DELETE(corpo({ stepId: contador, companyId: px, mes: "2026-11" }, "DELETE"))).status).toBe(404);
    expect(celula(await grade("2026-11"), px, "Enviar ao contador")).toMatchObject({ feito: false, atrasado: true });
  });

  it("recusa: passo automático (400), mês fora do calendário (400), empresa de outro grupo (404), membro (403) — nada gravado", async () => {
    loginAs(admin);
    const g = await grade();
    const auto = g.passos.find((p: { auto: string | null }) => p.auto === "categorizacao").id;
    const manual = g.passos.find((p: { name: string }) => p.name === "Comprovantes").id;
    expect((await marcar.POST(corpo({ stepId: auto, companyId: s.companies.pixel.id, mes: "2026-11" }, "POST"))).status).toBe(400);
    expect((await marcar.POST(corpo({ stepId: manual, companyId: s.companies.pixel.id, mes: "2026-10" }, "POST"))).status).toBe(400);
    expect((await marcar.POST(corpo({ stepId: manual, companyId: s.companies.outro.id, mes: "2026-11" }, "POST"))).status).toBe(404);
    loginAs(s.users.pixel);
    expect((await marcar.POST(corpo({ stepId: manual, companyId: s.companies.pixel.id, mes: "2026-11" }, "POST"))).status).toBe(403);
    expect(await prisma.closeTick.count()).toBe(0);
  });
});

describe("/api/calendario/passos (só superadmin)", () => {
  it("muda o dia de um automático (o atraso acompanha), cria e tira passo manual; nome de automático é fixo", async () => {
    loginAs(s.users.root);
    let g = await grade();
    const categ = g.passos.find((p: { auto: string | null }) => p.auto === "categorizacao").id;
    const px = s.companies.pixel.id;
    expect(celula(g, px, "categorizacao")).toMatchObject({ atrasado: true });
    expect((await passos.PATCH(corpo({ id: categ, dueDay: 9 }, "PATCH"))).status).toBe(200);
    g = await grade();
    expect(celula(g, px, "categorizacao")).toMatchObject({ atrasado: false });
    expect(g.passos.find((p: { id: string }) => p.id === categ).vence).toBe("2026-12-09");
    expect((await passos.PATCH(corpo({ id: categ, name: "Outro nome" }, "PATCH"))).status).toBe(400);

    const r = await passos.POST(corpo({ name: "Pagar impostos", dueDay: 20 }, "POST"));
    expect(r.status).toBe(201);
    const novo = (await r.json()).id;
    g = await grade();
    expect(g.passos.at(-1)).toMatchObject({ id: novo, name: "Pagar impostos", auto: null, vence: "2026-12-20" });
    expect(celula(g, px, "Pagar impostos")).toMatchObject({ aplica: true, feito: false, atrasado: false });
    expect((await passos.DELETE(corpo({ id: novo }, "DELETE"))).status).toBe(200);
    expect((await grade()).passos.some((p: { id: string }) => p.id === novo)).toBe(false);
    expect((await passos.DELETE(corpo({ id: categ }, "DELETE"))).status).toBe(400);
  });

  it("admin não muda passos (403); dia fora de 1–31 e nome vazio = 400", async () => {
    loginAs(admin);
    expect((await passos.POST(corpo({ name: "X", dueDay: 5 }, "POST"))).status).toBe(403);
    loginAs(s.users.root);
    expect((await passos.POST(corpo({ name: "X", dueDay: 0 }, "POST"))).status).toBe(400);
    expect((await passos.POST(corpo({ name: "X", dueDay: 32 }, "POST"))).status).toBe(400);
    expect((await passos.POST(corpo({ name: "  ", dueDay: 5 }, "POST"))).status).toBe(400);
    expect(await prisma.closeStep.count()).toBe(6);
  });
});

"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { LayoutDashboard, Building2, Landmark, Tag, ArrowLeftRight, CheckSquare, BarChart2, Settings, X, Target, DollarSign, TrendingUp, ChevronLeft, ChevronRight, LineChart, Users, LogOut, KeyRound, Layers, Workflow, ListChecks, FolderOpen, Files, Menu, CalendarCheck } from "lucide-react";

const mainNav = [
  { href: "/", label: "Dashboard", icon: LayoutDashboard },
  { href: "/fechamento", label: "Fechamento Meta", icon: ListChecks },
  // Checagem Meta (/checagem), Cobranças Meta (/cobrancas-meta) e Faturas Meta (/receipts) saíram do menu (dono,
  // 2026-11-16: "pode esconder essas guias") — as páginas continuam: o Fechamento Meta importa os PDFs no passo
  // "Faturas PDF" e leva às Cobranças Meta pelo link "sincronizar"; a Checagem abre por /checagem.
  { href: "/documents", label: "Documentos", icon: FolderOpen },
  { href: "/transactions", label: "Transactions", icon: ArrowLeftRight },
  { href: "/control", label: "Control", icon: CheckSquare },
  // Calendário de fechamento (dono, 2026-12-03): só admins e superadmin, como o Control; o selo vermelho = passos atrasados
  { href: "/calendario", label: "Calendário", icon: CalendarCheck },
  { href: "/plan", label: "Planning", icon: Target },
  { href: "/pl", label: "P&L", icon: TrendingUp },
  { href: "/analytics", label: "Analytics", icon: LineChart },
];

const settingsNav = [
  { href: "/accounts", label: "Accounts", icon: Landmark },
  { href: "/holdings", label: "Holdings", icon: Layers },
  { href: "/operations", label: "Operações", icon: Workflow },
  { href: "/companies", label: "Companies", icon: Building2 },
  { href: "/users", label: "Users", icon: Users },
  { href: "/integracoes", label: "Integrações", icon: KeyRound },
  { href: "/categories", label: "Categories", icon: Tag },
  { href: "/document-types", label: "Tipos de documento", icon: Files },
  { href: "/charts", label: "Charts", icon: BarChart2 },
  { href: "/exchange-rates", label: "Exchange Rates", icon: DollarSign },
];

export function Sidebar() {
  const pathname = usePathname();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [canSeeControl, setCanSeeControl] = useState(false); // superadmin e admins (cada um no seu escopo)

  // documentos vencidos + vencendo (selo no menu; muda de página → recarrega)
  const [docAlerts, setDocAlerts] = useState(0);
  // passos do calendário de fechamento que já passaram do dia e não estão feitos (só admins; o resto recebe 0)
  const [atrasos, setAtrasos] = useState(0);

  // Papel e selo: conferidos a cada troca de página. Falha momentânea (ex.: o app reiniciando num
  // deploy) NÃO apaga o que já se sabia — senão o "Control" sumia até recarregar a página.
  useEffect(() => {
    fetch("/api/me").then((r) => (r.ok ? r.json() : null)).then((me) => { if (me?.role) setCanSeeControl(me.role === "superadmin" || me.role === "admin"); }).catch(() => {});
    fetch("/api/documents?status=alerta").then((r) => (r.ok ? r.json() : null)).then((d) => { if (d?.documents) setDocAlerts(d.documents.length); }).catch(() => {});
    fetch("/api/calendario/atrasos").then((r) => (r.ok ? r.json() : null)).then((d) => { if (typeof d?.atrasados === "number") setAtrasos(d.atrasados); }).catch(() => {});
  }, [pathname]);
  useEffect(() => {
    const onAlertas = (e: Event) => setDocAlerts((e as CustomEvent<number>).detail);
    const onAtrasos = (e: Event) => setAtrasos((e as CustomEvent<number>).detail);
    window.addEventListener("documentos:alertas", onAlertas);
    window.addEventListener("calendario:atrasos", onAtrasos);
    return () => { window.removeEventListener("documentos:alertas", onAlertas); window.removeEventListener("calendario:atrasos", onAtrasos); };
  }, []);

  const nav = mainNav.filter(({ href }) => (href !== "/control" && href !== "/calendario") || canSeeControl);
  /** Selo vermelho por item do menu: quantidade e o que ela conta. */
  const selo: Record<string, { n: number; title: string }> = {
    "/documents": { n: docAlerts, title: "documentos vencidos ou vencendo" },
    "/calendario": { n: canSeeControl ? atrasos : 0, title: "passos do fechamento atrasados" },
  };
  const algumSelo = Object.values(selo).some((x) => x.n > 0);

  const isSettingsActive = settingsNav.some(({ href }) => pathname === href || pathname.startsWith(href + "/"));

  // Celular (dono, 2026-12-03: menu "botão ☰ no topo"): o menu abre por cima da tela e fecha ao escolher a tela,
  // ao tocar fora ou no ✕. Fica aberto só na página em que foi aberto — trocou de página, fecha sozinho.
  const [menuAbertoEm, setMenuAbertoEm] = useState<string | null>(null);
  const menuCelular = menuAbertoEm === pathname;
  const fecharMenu = () => setMenuAbertoEm(null);
  useEffect(() => {
    if (!menuCelular) return;
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setMenuAbertoEm(null); };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [menuCelular]);

  /** Os itens do menu principal — os mesmos no computador e no celular. */
  const itensPrincipais = (compacto: boolean, aoClicar?: () => void) => nav.map(({ href, label, icon: Icon }) => {
    const active = href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(href + "/");
    return (
      <Link
        key={href}
        href={href}
        onClick={aoClicar}
        title={compacto ? label : undefined}
        className={`flex items-center gap-3 px-2.5 py-2.5 rounded-lg text-[13.5px] font-medium transition-all ${
          compacto ? "justify-center" : ""
        } ${
          active
            ? "bg-[#e6f7f5] text-[#007a6e]"
            : "text-[#6b7280] hover:text-[#374151] hover:bg-[#f3f4f6]"
        }`}
      >
        <span className="relative shrink-0">
          <Icon className={`w-[17px] h-[17px] ${active ? "text-[#00b9a5]" : "text-[#9ca3af]"}`} />
          {compacto && (selo[href]?.n ?? 0) > 0 && <span className="absolute -top-1 -right-1 w-2 h-2 rounded-full bg-rose-500" />}
        </span>
        {!compacto && label}
        {!compacto && (selo[href]?.n ?? 0) > 0 && (
          <span title={selo[href].title} className="ml-auto min-w-5 h-5 px-1.5 rounded-full bg-rose-500 text-white text-[11px] font-semibold flex items-center justify-center tabular-nums">{selo[href].n}</span>
        )}
      </Link>
    );
  });

  /** Os itens de Settings (lista aberta) — os mesmos no computador e no celular. */
  const itensConfig = (aoClicar: () => void) => settingsNav.map(({ href, label, icon: Icon }) => {
    const active = pathname === href || pathname.startsWith(href + "/");
    return (
      <Link key={href} href={href} onClick={aoClicar}
        className={`flex items-center gap-3 px-3 py-2.5 rounded-lg text-[13.5px] font-medium transition-all ${active ? "bg-[#e6f7f5] text-[#007a6e]" : "text-[#6b7280] hover:text-[#374151] hover:bg-[#f3f4f6]"}`}>
        <Icon className={`w-[17px] h-[17px] shrink-0 ${active ? "text-[#00b9a5]" : "text-[#9ca3af]"}`} />
        {label}
      </Link>
    );
  });

  const versao = <p className="text-[11px] text-[#9ca3af]">PixelFinance <span className="text-[#d1d5db]">v{process.env.NEXT_PUBLIC_BUILD_ID ?? "dev"}</span></p>;
  const sair = (
    /* sair = encerrar a sessão da Cloudflare (o único login do app) */
    <a href="/cdn-cgi/access/logout" title="Sair" className="p-2 rounded-lg text-[#9ca3af] hover:text-[#6b7280] hover:bg-[#f3f4f6] transition-all">
      <LogOut className="w-4 h-4" />
    </a>
  );

  return (
    <>
    {/* celular: barra no topo com o ☰ */}
    <header className="md:hidden shrink-0 h-12 flex items-center gap-3 px-4 bg-white border-b border-[#e8eaed]">
      <button onClick={() => setMenuAbertoEm(pathname)} aria-label="Abrir o menu" className="relative -ml-1.5 p-1.5 rounded-lg text-[#374151] hover:bg-[#f3f4f6]">
        <Menu className="w-5 h-5" />
        {algumSelo && <span className="absolute top-1 right-1 w-2 h-2 rounded-full bg-rose-500" />}
      </button>
      <img src="/logo.png" alt="ActiveView" className="w-7 h-7 rounded-lg object-contain shrink-0" />
      <span className="text-[#2d3748] text-[15px] font-semibold tracking-tight">Finance</span>
    </header>

    {/* celular: o menu aberto por cima da tela */}
    {menuCelular && (
      <div className="md:hidden fixed inset-0 z-50 flex" role="dialog" aria-label="Menu">
        <div className="absolute inset-0 bg-black/30" onClick={fecharMenu} />
        <div className="relative w-72 max-w-[85vw] h-full bg-white shadow-xl flex flex-col">
          <div className="h-12 shrink-0 flex items-center justify-between px-4 border-b border-[#e8eaed]">
            <div className="flex items-center gap-2.5">
              <img src="/logo.png" alt="ActiveView" className="w-7 h-7 rounded-lg object-contain shrink-0" />
              <span className="text-[#2d3748] text-[15px] font-semibold tracking-tight">Finance</span>
            </div>
            <button onClick={fecharMenu} aria-label="Fechar o menu" className="p-1.5 rounded-lg text-[#9ca3af] hover:text-[#6b7280] hover:bg-[#f3f4f6]">
              <X className="w-4 h-4" />
            </button>
          </div>
          <nav className="flex-1 overflow-y-auto px-2 py-3 space-y-0.5">
            {itensPrincipais(false, fecharMenu)}
            <div className="mt-3 pt-3 border-t border-[#e8eaed] space-y-0.5">
              <span className="block px-3 pb-1 text-[11px] font-semibold text-[#9ca3af] uppercase tracking-wider">Settings</span>
              {itensConfig(fecharMenu)}
            </div>
          </nav>
          <div className="px-3 py-3 border-t border-[#e8eaed] flex items-center justify-between">{versao}{sair}</div>
        </div>
      </div>
    )}

    {/* computador: o menu na lateral, como sempre */}
    <aside className={`${collapsed ? "w-14" : "w-60"} relative shrink-0 hidden md:flex flex-col min-h-screen bg-white border-r border-[#e8eaed] transition-all duration-200`}>

      {/* Logo + collapse toggle */}
      <div className={`flex items-center border-b border-[#e8eaed] h-[73px] ${collapsed ? "justify-center px-2" : "justify-between px-4"}`}>
        {!collapsed && (
          <div className="flex items-center gap-2.5">
            <img src="/logo.png" alt="ActiveView" className="w-8 h-8 rounded-lg object-contain shrink-0" />
            <span className="text-[#2d3748] text-[15px] font-semibold tracking-tight">Finance</span>
          </div>
        )}
        {collapsed && (
          <img src="/logo.png" alt="ActiveView" className="w-8 h-8 rounded-lg object-contain" />
        )}
        <button
          onClick={() => { setCollapsed(v => !v); setSettingsOpen(false); }}
          className="p-1.5 rounded-lg text-[#9ca3af] hover:text-[#6b7280] hover:bg-[#f3f4f6] transition-all shrink-0"
          title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
        >
          {collapsed ? <ChevronRight className="w-3.5 h-3.5" /> : <ChevronLeft className="w-3.5 h-3.5" />}
        </button>
      </div>

      {/* Nav */}
      <nav className="flex-1 px-2 py-4 space-y-0.5">
        {itensPrincipais(collapsed)}
      </nav>

      {/* Settings flyout — inline when expanded, absolute popup when collapsed */}
      {settingsOpen && !collapsed && (
        <div className="px-3 pb-2 border-t border-[#e8eaed] pt-3 space-y-0.5">
          <div className="flex items-center justify-between px-3 pb-1">
            <span className="text-[11px] font-semibold text-[#9ca3af] uppercase tracking-wider">Settings</span>
            <button onClick={() => setSettingsOpen(false)} className="text-[#9ca3af] hover:text-[#6b7280]">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          {itensConfig(() => setSettingsOpen(false))}
        </div>
      )}
      {settingsOpen && collapsed && (
        <div className="absolute bottom-12 left-14 z-50 bg-white border border-[#e8eaed] rounded-xl shadow-xl py-2 w-48">
          <div className="px-3 pb-1.5">
            <span className="text-[11px] font-semibold text-[#9ca3af] uppercase tracking-wider">Settings</span>
          </div>
          {settingsNav.map(({ href, label, icon: Icon }) => {
            const active = pathname === href || pathname.startsWith(href + "/");
            return (
              <Link key={href} href={href} onClick={() => setSettingsOpen(false)}
                className={`flex items-center gap-2.5 px-3 py-2 text-[13px] font-medium transition-all ${active ? "text-[#007a6e] bg-[#e6f7f5]" : "text-[#6b7280] hover:text-[#374151] hover:bg-[#f3f4f6]"}`}>
                <Icon className={`w-4 h-4 shrink-0 ${active ? "text-[#00b9a5]" : "text-[#9ca3af]"}`} />
                {label}
              </Link>
            );
          })}
        </div>
      )}

      {/* Footer */}
      <div className={`px-2 py-3 border-t border-[#e8eaed] flex items-center ${collapsed ? "justify-center gap-1 flex-col" : "justify-between px-3"}`}>
        {!collapsed && versao}
        {sair}
        <button
          onClick={() => setSettingsOpen((v) => !v)}
          title="Settings"
          className={`p-2 rounded-lg transition-all ${
            settingsOpen || isSettingsActive
              ? "bg-[#e6f7f5] text-[#00b9a5]"
              : "text-[#9ca3af] hover:text-[#6b7280] hover:bg-[#f3f4f6]"
          }`}
        >
          <Settings className="w-4 h-4" />
        </button>
      </div>
    </aside>
    </>
  );
}

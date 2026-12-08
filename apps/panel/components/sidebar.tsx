"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import {
  Activity, BellRing, Building2, MessageSquareText, BrainCircuit, Bot, FileSearch, FlaskConical, Gavel, TrendingUp, Plug, LayoutDashboard, LogOut, Menu, Moon, Network, PlayCircle, Settings, Share2, ShieldCheck, Store, Sun, Users, X,
} from "lucide-react";

const GROUPS = [
  { title: "Operaciones", items: [
    { href: "/", label: "Centro de operaciones", icon: LayoutDashboard },
    { href: "/alertas", label: "Alertas priorizadas", icon: BellRing, badge: "alerts" },
    { href: "/investigaciones", label: "Dictámenes IA", icon: Bot, badge: "queue" },
    { href: "/moderacion", label: "Moderación", icon: Gavel },
  ] },
  { title: "Investigación", items: [
    { href: "/grafo", label: "Grafo de vínculos", icon: Share2 },
    { href: "/replay", label: "Replay forense", icon: PlayCircle },
    { href: "/resenas", label: "Reseñas", icon: MessageSquareText },
    { href: "/negocios", label: "Negocios", icon: Building2 },
    { href: "/usuarios", label: "Usuarios e IRU", icon: Users },
  ] },
  { title: "Registro y auditoría", items: [
    { href: "/eventos", label: "Eventos en vivo", icon: Activity },
    { href: "/mcp", label: "Auditoría MCP", icon: Network },
    { href: "/custodia", label: "Cadena de custodia", icon: FileSearch },
  ] },
  { title: "Analítica", items: [
    { href: "/modelo", label: "Modelo e IA", icon: BrainCircuit },
    { href: "/modelo/validacion", label: "Validación del modelo", icon: FlaskConical },
    { href: "/modelo/monitoreo", label: "Deriva y falsos positivos", icon: TrendingUp },
  ] },
  { title: "Sistema", items: [
    { href: "/configuracion", label: "Configuración", icon: Settings },
    { href: "/configuracion/integraciones", label: "IA y MCP (Claude)", icon: Plug },
  ] },
] as const;

function ThemeToggle() {
  const [dark, setDark] = useState(true);
  useEffect(() => setDark(document.documentElement.dataset.theme !== "light"), []);
  const toggle = () => {
    const next = !dark;
    setDark(next);
    document.documentElement.dataset.theme = next ? "dark" : "light";
    try { localStorage.setItem("theme", next ? "dark" : "light"); } catch {}
  };
  return (
    <button onClick={toggle} className="grid size-7 place-items-center rounded-[3px] text-ink-3 hover:bg-surface-3 hover:text-ink" aria-label="Cambiar tema">
      {dark ? <Sun className="size-3.5" /> : <Moon className="size-3.5" />}
    </button>
  );
}

export function Sidebar({ user, role, openAlerts, pendingDossiers }: { user: string; role: string; openAlerts: number; pendingDossiers: number }) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [path]);
  const badges: Record<string, number> = { alerts: openAlerts, queue: pendingDossiers };

  const nav = (
    <nav className="flex flex-1 flex-col gap-4 overflow-y-auto" aria-label="Principal">
      {GROUPS.map((g) => (
        <div key={g.title}>
          <div className="label mb-1 px-2 text-[9.5px]">{g.title}</div>
          {g.items.map((it) => {
            const Icon = it.icon;
            const active = it.href === "/" ? path === "/" : path.startsWith(it.href) && !g.items.some((o) => o.href.length > it.href.length && path.startsWith(o.href));
            const b = "badge" in it ? badges[it.badge] : 0;
            return (
              <Link key={it.href} href={it.href} aria-current={active ? "page" : undefined}
                className={`relative flex items-center gap-2.5 rounded-[3px] px-2 py-1.5 text-[13px] transition-colors ${active ? "bg-accent-soft text-ink" : "text-ink-2 hover:bg-surface-3 hover:text-ink"}`}>
                {active && <span className="absolute inset-y-1 left-0 w-0.5 rounded bg-accent" />}
                <Icon className={`size-4 ${active ? "text-accent" : ""}`} />
                <span className="flex-1 truncate">{it.label}</span>
                {b > 0 && <span className="mono rounded-[2px] bg-surface-3 px-1.5 text-[10.5px] text-ink">{b}</span>}
              </Link>
            );
          })}
        </div>
      ))}
      <div className="mt-auto">
        <a href="/demo" target="_blank" className="flex items-center gap-2.5 rounded-[3px] px-2 py-1.5 text-[13px] text-ink-3 hover:bg-surface-3 hover:text-ink">
          <Store className="size-4" /> Plataforma instrumentada ↗
        </a>
      </div>
    </nav>
  );

  const footer = (
    <div className="flex items-center gap-2 border-t border-line pt-3">
      <div className="mono grid size-7 place-items-center rounded-[3px] bg-surface-3 text-[11px] font-semibold uppercase text-ink">{user.slice(0, 2)}</div>
      <div className="min-w-0 flex-1 leading-tight">
        <div className="truncate text-[12.5px] font-medium">{user}</div>
        <div className="text-[11px] text-ink-3">{role === "admin" ? "Administrador" : "Analista forense"}</div>
      </div>
      <ThemeToggle />
      <form action="/api/logout" method="post">
        <button className="grid size-7 place-items-center rounded-[3px] text-ink-3 hover:bg-surface-3 hover:text-ink" aria-label="Cerrar sesión"><LogOut className="size-3.5" /></button>
      </form>
    </div>
  );

  const brand = (
    <Link href="/" className="flex items-center gap-2.5 px-1">
      <div className="grid size-7 place-items-center rounded-[3px] bg-accent text-white"><ShieldCheck className="size-4" /></div>
      <div className="leading-tight">
        <div className="text-[13px] font-semibold tracking-tight">HUEQUITAS<span className="text-accent">·</span>TRUST</div>
        <div className="mono text-[10px] text-ink-3">forensic console v1</div>
      </div>
    </Link>
  );

  return (
    <>
      <div className="hidden w-56 shrink-0 border-r border-line bg-surface lg:block no-print">
        <aside className="sticky top-0 flex h-screen flex-col gap-5 px-2.5 py-3.5">{brand}{nav}{footer}</aside>
      </div>
      <header className="sticky top-0 z-30 flex items-center justify-between border-b border-line bg-surface px-4 py-2.5 lg:hidden no-print">
        {brand}
        <button onClick={() => setOpen(true)} className="grid size-8 place-items-center rounded-[3px] border border-line-strong" aria-label="Abrir menú"><Menu className="size-4" /></button>
      </header>
      {open && (
        <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true">
          <div className="absolute inset-0 bg-black/60" onClick={() => setOpen(false)} />
          <div className="absolute inset-y-0 left-0 flex w-72 max-w-[85vw] flex-col gap-5 border-r border-line bg-surface px-3 py-4">
            <div className="flex items-center justify-between">{brand}
              <button onClick={() => setOpen(false)} className="grid size-8 place-items-center" aria-label="Cerrar menú"><X className="size-4" /></button>
            </div>
            {nav}{footer}
          </div>
        </div>
      )}
    </>
  );
}

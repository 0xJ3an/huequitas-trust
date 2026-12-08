"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, FlaskConical, LogOut, MapPin, Pencil, Search, Star, Trash2, UtensilsCrossed } from "lucide-react";

interface Biz { ref: string; name: string; category: string; zone: string }
interface MyReview { ref: string; biz: Biz; rating: number; text: string; deleted?: boolean }
interface Tracker {
  identify(ref: string): void; reset(): void; flush(): void;
  track(type: string, o?: { business?: string; review?: string; data?: Record<string, unknown> }): void;
  composition(el: HTMLTextAreaElement): { snapshot(): { compose_ms: number; keystrokes: number; pasted: boolean; pasted_chars: number }; reset(): void };
}
declare global { interface Window { HuequitasTracker?: Tracker } }
const T = () => window.HuequitasTracker;

const bizData = (b: Biz) => ({ business_name: b.name, category: b.category, zone: b.zone });

export function DemoApp({ businesses }: { businesses: Biz[] }) {
  const [user, setUser] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<Biz | null>(null);
  const [rating, setRating] = useState(0);
  const [text, setText] = useState("");
  const [mine, setMine] = useState<MyReview[]>([]);
  const [editing, setEditing] = useState<MyReview | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const opened = useRef(0);
  const ta = useRef<HTMLTextAreaElement>(null);
  const comp = useRef<ReturnType<Tracker["composition"]> | null>(null);

  useEffect(() => { T()?.track("page.view", { data: { path: "/demo" } }); }, []);
  useEffect(() => {
    if (ta.current && T()) { comp.current = T()!.composition(ta.current); }
  }, [open, editing]);

  const flash = (m: string) => { setToast(m); setTimeout(() => setToast(null), 2500); };

  function login(e: React.FormEvent) {
    e.preventDefault();
    const ref = name.trim().toLowerCase().replace(/[^\w.-]/g, "").slice(0, 40);
    if (ref.length < 3) return;
    T()?.identify(`demo-${ref}`);
    const isNew = !localStorage.getItem(`demo-user-${ref}`);
    if (isNew) { localStorage.setItem(`demo-user-${ref}`, "1"); T()?.track("auth.register", { data: { name: name.trim() } }); }
    T()?.track("auth.login", { data: { result: "success" } });
    setUser(ref);
  }
  function logout() { T()?.track("auth.logout"); T()?.flush(); T()?.reset(); setUser(null); setOpen(null); }

  function openBiz(b: Biz) {
    setOpen(b); setRating(0); setText(""); opened.current = performance.now();
    T()?.track("business.view", { business: b.ref, data: { ...bizData(b), duration_ms: 0 } });
  }
  function closeBiz() {
    if (open) T()?.track("business.view", { business: open.ref, data: { ...bizData(open), duration_ms: Math.round(performance.now() - opened.current) } });
    setOpen(null); setEditing(null);
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!open || !rating || text.trim().length < 10) return flash("Elige estrellas y escribe al menos 10 caracteres");
    const c = comp.current?.snapshot() ?? { compose_ms: 0, keystrokes: 0, pasted: false, pasted_chars: 0 };
    if (editing) {
      T()?.track("review.edit", { review: editing.ref, business: open.ref, data: { rating, text, ...bizData(open) } });
      setMine((m) => m.map((r) => (r.ref === editing.ref ? { ...r, rating, text } : r)));
      flash("Reseña editada (versión preservada)");
    } else {
      const ref = `demo-${crypto.randomUUID()}`;
      T()?.track("review.create", { review: ref, business: open.ref, data: { rating, text, ...c, ...bizData(open) } });
      setMine((m) => [{ ref, biz: open, rating, text }, ...m]);
      flash("Reseña publicada");
    }
    comp.current?.reset();
    closeBiz();
  }

  function remove(r: MyReview) {
    T()?.track("review.delete", { review: r.ref, data: { reason: "user_request" } });
    setMine((m) => m.map((x) => (x.ref === r.ref ? { ...x, deleted: true } : x)));
    flash("Reseña eliminada (el evento queda registrado)");
  }

  const list = useMemo(() => businesses.filter((b) => !q || `${b.name} ${b.category} ${b.zone}`.toLowerCase().includes(q.toLowerCase())), [businesses, q]);

  return (
    <div className="min-h-screen bg-[#fffaf3] text-[#2b1d0e] [color-scheme:light]">
      <div className="flex items-center justify-center gap-2 bg-[#2b1d0e] px-4 py-1.5 text-center text-xs text-[#fde8c8]">
        <FlaskConical className="size-3.5" /> Entorno controlado de pruebas · los eventos se capturan con el rastreador de Huequitas Trust
      </div>
      <header className="border-b border-[#f0dfc4] bg-white/70 backdrop-blur">
        <div className="mx-auto flex max-w-5xl items-center gap-3 px-4 py-3">
          <div className="grid size-9 place-items-center rounded-full bg-[#e8590c] text-white"><UtensilsCrossed className="size-4" /></div>
          <div className="leading-tight"><div className="font-semibold">Huequitas</div><div className="text-[11px] text-[#8a6a45]">el mapa de los sabores ocultos</div></div>
          <div className="ml-auto">
            {user ? (
              <button onClick={logout} className="inline-flex items-center gap-1.5 rounded-full border border-[#f0dfc4] px-3 py-1.5 text-sm"><LogOut className="size-3.5" />{user}</button>
            ) : null}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 py-6">
        {!user ? (
          <form onSubmit={login} className="mx-auto mt-10 max-w-sm rounded-2xl border border-[#f0dfc4] bg-white p-6 shadow-sm">
            <h1 className="text-xl font-semibold">Ingresa para reseñar</h1>
            <p className="mt-1 text-sm text-[#8a6a45]">Usuario de prueba (no uses datos reales).</p>
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="ej. maria.quito" className="mt-4 w-full rounded-xl border border-[#f0dfc4] px-3 py-2 outline-none focus:border-[#e8590c]" />
            <button className="mt-3 w-full rounded-xl bg-[#e8590c] py-2 font-medium text-white hover:bg-[#d24f0a]">Entrar</button>
          </form>
        ) : open ? (
          <section>
            <button onClick={closeBiz} className="mb-4 inline-flex items-center gap-1 text-sm text-[#8a6a45]"><ArrowLeft className="size-4" />Volver</button>
            <div className="rounded-2xl border border-[#f0dfc4] bg-white p-6">
              <div className="text-xs uppercase tracking-wide text-[#e8590c]">{open.category}</div>
              <h1 className="mt-1 text-2xl font-semibold">{open.name}</h1>
              <div className="mt-1 inline-flex items-center gap-1 text-sm text-[#8a6a45]"><MapPin className="size-3.5" />{open.zone}, Quito</div>
              <form onSubmit={submit} className="mt-6 space-y-3">
                <div className="flex gap-1" role="radiogroup" aria-label="Calificación">
                  {[1, 2, 3, 4, 5].map((n) => (
                    <button type="button" key={n} onClick={() => setRating(n)} aria-label={`${n} estrellas`}>
                      <Star className={`size-7 ${n <= rating ? "fill-[#f59f00] text-[#f59f00]" : "text-[#e9d8bd]"}`} />
                    </button>
                  ))}
                </div>
                <textarea ref={ta} value={text} onChange={(e) => setText(e.target.value)} rows={4} maxLength={2000}
                  onFocus={() => T()?.track("review.form_open", { business: open.ref, data: bizData(open) })}
                  placeholder="Cuéntanos tu experiencia: ¿qué pediste, cuánto pagaste, cómo te atendieron?" className="w-full rounded-xl border border-[#f0dfc4] p-3 outline-none focus:border-[#e8590c]" />
                <button className="rounded-xl bg-[#e8590c] px-5 py-2 font-medium text-white hover:bg-[#d24f0a]">{editing ? "Guardar cambios" : "Publicar reseña"}</button>
              </form>
            </div>
          </section>
        ) : (
          <>
            <div className="relative">
              <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-[#8a6a45]" />
              <input value={q} onChange={(e) => setQ(e.target.value)} onBlur={() => q && T()?.track("search", { data: { term: q } })}
                placeholder="Busca encebollado, hornado, ceviche…" className="w-full rounded-2xl border border-[#f0dfc4] bg-white py-3 pl-10 pr-4 outline-none focus:border-[#e8590c]" />
            </div>
            <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {list.map((b) => (
                <button key={b.ref} onClick={() => openBiz(b)} className="rounded-2xl border border-[#f0dfc4] bg-white p-4 text-left transition hover:-translate-y-0.5 hover:shadow-md">
                  <div className="text-xs uppercase tracking-wide text-[#e8590c]">{b.category}</div>
                  <div className="mt-1 font-semibold">{b.name}</div>
                  <div className="mt-1 inline-flex items-center gap-1 text-xs text-[#8a6a45]"><MapPin className="size-3" />{b.zone}</div>
                </button>
              ))}
            </div>
            {mine.length > 0 && (
              <section className="mt-8">
                <h2 className="mb-2 font-semibold">Mis reseñas</h2>
                <ul className="space-y-2">
                  {mine.map((r) => (
                    <li key={r.ref} className={`flex items-start gap-3 rounded-xl border border-[#f0dfc4] bg-white p-3 text-sm ${r.deleted ? "opacity-40" : ""}`}>
                      <div className="flex-1"><div className="font-medium">{r.biz.name} · {"★".repeat(r.rating)}</div><p className="text-[#6b5236]">{r.text}</p></div>
                      {!r.deleted && <>
                        <button onClick={() => { setEditing(r); setOpen(r.biz); setRating(r.rating); setText(r.text); }} aria-label="Editar"><Pencil className="size-4" /></button>
                        <button onClick={() => remove(r)} aria-label="Eliminar"><Trash2 className="size-4" /></button>
                      </>}
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </>
        )}
      </main>
      {toast && <div role="status" className="fixed bottom-4 left-1/2 -translate-x-1/2 rounded-full bg-[#2b1d0e] px-4 py-2 text-sm text-white shadow-lg">{toast}</div>}
    </div>
  );
}

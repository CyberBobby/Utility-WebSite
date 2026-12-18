import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, MapPin, Plus, Search, X, Pencil, Trash2 } from "lucide-react";

type Category = { id: string; name: string; color: string };
type Point = { id: string; name: string; category_id: string; city: string; address: string; lat: number; lng: number; website: string; source_url: string; notes: string; approximate: boolean };
type Draft = Omit<Point, "id"> & { id?: string };
type MapData = { categories: Category[]; points: Point[] };
type Props = { username: string; password: string; isAdmin: boolean };
const functionUrl = "https://eswmpsrnadpmqdccgesq.supabase.co/functions/v1/interactive-map";
const anonKey = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImVzd21wc3JuYWRwbXFkY2NnZXNxIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTc2MTU3NjUsImV4cCI6MjExMzE5MTc2NX0.5Vyk8cwzgyUyeRgyFjGyJTvsmC02VY8EayZ19dIgOVE";
const limit = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
function project(lat: number, lng: number, z: number): [number, number] {
  const scale = 256 * 2 ** z;
  const s = Math.sin(limit(lat, -85.0511, 85.0511) * Math.PI / 180);
  return [(lng + 180) / 360 * scale, (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * scale];
}
function unproject(x: number, y: number, z: number): [number, number] {
  const scale = 256 * 2 ** z;
  return [limit(Math.atan(Math.sinh(Math.PI * (1 - 2 * y / scale))) * 180 / Math.PI, -85, 85), ((x / scale * 360) % 360 + 360) % 360 - 180];
}
const initial: [number, number] = [45.45, 9.1];

export default function LocationWorkspace({ username, password, isAdmin }: Props) {
  const [data, setData] = useState<MapData>({ categories: [], points: [] });
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const [group, setGroup] = useState<Point[]>([]);
  const [center, setCenter] = useState<[number, number]>(initial);
  const [zoom, setZoom] = useState(8);
  const [size, setSize] = useState({ w: 800, h: 550 });
  const [draft, setDraft] = useState<Draft | null>(null);
  const [placing, setPlacing] = useState(false);
  const [newCategory, setNewCategory] = useState("");
  const [color, setColor] = useState("#38bdf8");
  const map = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; cx: number; cy: number; moved: boolean } | null>(null);

  async function api(action: string, extra: Record<string, unknown> = {}) {
    const res = await fetch(functionUrl, { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + anonKey, apikey: anonKey }, body: JSON.stringify({ username, password, action, ...extra }) });
    const body = await res.json().catch(() => ({ error: "Risposta del server non valida" }));
    if (!res.ok) throw new Error(body.error || "Errore " + res.status);
    return body;
  }
  async function reload() {
    setLoading(true); setError("");
    try { setData(await api("list") as MapData); }
    catch (e) { setError(e instanceof Error ? e.message : "Caricamento non riuscito"); }
    finally { setLoading(false); }
  }
  useEffect(() => { void reload(); }, [username, password]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const el = map.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const cats = useMemo(() => new Map(data.categories.map(c => [c.id, c])), [data.categories]);
  const points = useMemo(() => data.points.filter(p => (!category || p.category_id === category) && (p.name + " " + p.city + " " + p.address + " " + p.notes).toLowerCase().includes(search.trim().toLowerCase())), [data.points, category, search]);
  const active = data.points.find(p => p.id === selected);
  const [cx, cy] = project(center[0], center[1], zoom);
  const left = cx - size.w / 2, top = cy - size.h / 2;
  const tiles: { x: number; y: number; left: number; top: number }[] = [];
  for (let x = Math.floor(left / 256); x <= Math.floor((left + size.w) / 256); x++) {
    for (let y = Math.floor(top / 256); y <= Math.floor((top + size.h) / 256); y++) {
      if (y >= 0 && y < 2 ** zoom) tiles.push({ x: ((x % 2 ** zoom) + 2 ** zoom) % 2 ** zoom, y, left: x * 256 - left, top: y * 256 - top });
    }
  }
  const groups = new Map<string, Point[]>();
  for (const p of points) {
    const key = p.lat + "," + p.lng;
    groups.set(key, [...(groups.get(key) || []), p]);
  }
  function focus(p: Point) {
    setSelected(p.id); setGroup([]); setCenter([p.lat, p.lng]); setZoom(p.approximate ? 11 : 14);
  }
  function down(e: React.PointerEvent<HTMLDivElement>) {
    if ((e.target as HTMLElement).closest("button,a")) return;
    drag.current = { x: e.clientX, y: e.clientY, cx, cy, moved: false };
    e.currentTarget.setPointerCapture(e.pointerId);
  }
  function move(e: React.PointerEvent<HTMLDivElement>) {
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.x, dy = e.clientY - d.y;
    if (Math.abs(dx) + Math.abs(dy) > 4) d.moved = true;
    if (d.moved && !placing) setCenter(unproject(d.cx - dx, d.cy - dy, zoom));
  }
  function up(e: React.PointerEvent<HTMLDivElement>) {
    const d = drag.current; drag.current = null;
    if (!d || d.moved || !placing || !draft) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const [lat, lng] = unproject(left + e.clientX - rect.left, top + e.clientY - rect.top, zoom);
    setDraft({ ...draft, lat: +lat.toFixed(6), lng: +lng.toFixed(6), approximate: false });
    setPlacing(false);
  }
  async function change(action: string, extra: Record<string, unknown>) {
    setBusy(true); setError("");
    try { await api(action, extra); await reload(); return true; }
    catch (e) { setError(e instanceof Error ? e.message : "Operazione fallita"); return false; }
    finally { setBusy(false); }
  }
  function newPoint() {
    setDraft({ name: "", category_id: category || data.categories[0]?.id || "", city: "", address: "", lat: center[0], lng: center[1], website: "", source_url: "", notes: "", approximate: true });
    setPlacing(false);
  }
  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (draft && await change("save-point", { point: draft })) { setDraft(null); setPlacing(false); }
  }
  return <main className="min-h-screen bg-slate-950 text-slate-100">
    <div className="mx-auto max-w-[1600px] px-4 py-5 md:px-8">
      <a href="#/" className="inline-flex items-center gap-2 text-sm text-sky-300"><ArrowLeft size={16}/> Torna a Utility</a>
      <header className="my-5 flex flex-wrap items-end justify-between gap-4">
        <div><p className="text-xs font-semibold uppercase tracking-[0.2em] text-sky-400">Utility · Mappa operativa</p>
          <h1 className="mt-1 text-3xl font-bold md:text-4xl">Location Finder</h1>
          <p className="mt-1 text-sm text-slate-400">Waypoint, service e location del Nord Italia</p></div>
        {isAdmin && <button onClick={newPoint} disabled={!data.categories.length} className="inline-flex items-center gap-2 rounded-xl bg-sky-500 px-4 py-2 font-semibold text-slate-950 disabled:opacity-50"><Plus size={18}/> Nuovo waypoint</button>}
      </header>
      {error && <div role="alert" className="mb-4 rounded-lg bg-red-950 p-3 text-red-200">{error} <button className="underline" onClick={reload}>Riprova</button></div>}
      <div className="grid gap-4 lg:grid-cols-[320px_minmax(0,1fr)]">
        <aside className="order-2 flex min-h-0 flex-col rounded-2xl border border-slate-800 bg-slate-900 p-4 lg:order-1">
          <label className="flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2"><Search size={16} className="text-slate-400"/><input className="min-w-0 flex-1 bg-transparent outline-none" placeholder="Cerca luogo o città" value={search} onChange={e => setSearch(e.target.value)}/></label>
          <label className="mt-4 text-xs font-semibold uppercase tracking-wider text-slate-400">Categoria
            <select className="mt-2 block w-full rounded-lg border border-slate-700 bg-slate-950 p-2 text-sm" value={category} onChange={e => { setCategory(e.target.value); setGroup([]); }}>
              <option value="">Tutte le categorie</option>{data.categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
          <div className="mt-4 flex items-center justify-between border-t border-slate-800 pt-4"><h2 className="font-semibold">Risultati</h2><span className="text-sm text-slate-400">{loading ? "…" : points.length}</span></div>
          <div className="mt-2 max-h-[440px] space-y-1 overflow-auto lg:max-h-[55vh]">
            {points.map(p => <button key={p.id} onClick={() => focus(p)} className={"block w-full rounded-lg p-2.5 text-left " + (selected === p.id ? "bg-sky-950 ring-1 ring-sky-600" : "hover:bg-slate-800")}>
              <span className="flex items-center gap-2 font-medium"><i className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: cats.get(p.category_id)?.color }}/>{p.name}</span>
              <span className="ml-4 block text-xs text-slate-400">{cats.get(p.category_id)?.name} · {p.city}</span>
            </button>)}
            {!loading && !points.length && <p className="py-3 text-sm text-slate-400">Nessun risultato.</p>}
          </div>
          {isAdmin && <details className="mt-4 border-t border-slate-800 pt-3 text-sm"><summary className="cursor-pointer">Gestisci categorie</summary>
            <form className="mt-3 flex flex-wrap gap-2" onSubmit={async e => { e.preventDefault(); if (await change("create-category", { name: newCategory, color })) setNewCategory(""); }}>
              <input required placeholder="Nome categoria" value={newCategory} onChange={e => setNewCategory(e.target.value)} className="min-w-0 flex-1 rounded bg-slate-800 p-2"/>
              <input aria-label="Colore" type="color" value={color} onChange={e => setColor(e.target.value)}/>
              <button disabled={busy} className="rounded bg-sky-700 px-3">Aggiungi</button>
            </form>
            {data.categories.map(c => <div key={c.id} className="mt-2 flex justify-between"><span>{c.name}</span><button disabled={busy || data.points.some(p => p.category_id === c.id)} className="text-red-300 disabled:opacity-30" onClick={() => { if (confirm("Eliminare la categoria?")) void change("delete-category", { id: c.id }); }}>Elimina</button></div>)}
          </details>}
        </aside>
        <section className="order-1 min-w-0 lg:order-2">
          {placing && <p className="mb-2 rounded bg-amber-950 p-2 text-sm text-amber-200">Clicca sulla posizione desiderata. <button className="underline" onClick={() => setPlacing(false)}>Annulla</button></p>}
          <div ref={map} className="relative h-[52vh] min-h-[330px] overflow-hidden rounded-2xl border border-slate-700 bg-slate-800 touch-none select-none lg:h-[65vh]"
            onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => { drag.current = null; }}>
            {tiles.map(t => <img key={zoom + "/" + t.x + "/" + t.y + "/" + t.left} src={"https://tile.openstreetmap.org/" + zoom + "/" + t.x + "/" + t.y + ".png"} alt="" draggable={false} className="pointer-events-none absolute max-w-none" style={{ left: t.left, top: t.top, width: 256, height: 256 }}/>)}
            {[...groups.values()].map(g => {
              const p = g[0], [x, y] = project(p.lat, p.lng, zoom), px = x - left, py = y - top;
              if (px < -16 || py < -16 || px > size.w + 16 || py > size.h + 16) return null;
              return <button key={p.id} aria-label={g.length > 1 ? g.length + " luoghi" : p.name} title={p.name} onClick={() => g.length > 1 ? setGroup(g) : focus(p)}
                className={"absolute flex items-center justify-center rounded-full border-2 border-white text-xs font-bold text-white shadow-lg " + (g.some(v => v.id === selected) ? "ring-4 ring-yellow-400" : "")}
                style={{ left: px, top: py, transform: "translate(-50%,-50%)", width: g.length > 1 ? 34 : 20, height: g.length > 1 ? 34 : 20, background: g.length > 1 ? "#0369a1" : cats.get(p.category_id)?.color || "#64748b" }}>{g.length > 1 ? g.length : ""}</button>;
            })}
            {group.length > 0 && <div className="absolute left-3 top-3 max-h-60 overflow-auto rounded-xl bg-slate-950 p-3 shadow-xl">
              <button className="mb-2 text-xs text-sky-300" onClick={() => setGroup([])}>Chiudi ×</button>
              {group.map(p => <button key={p.id} className="block py-1 text-left text-sm" onClick={() => focus(p)}>{p.name}</button>)}
            </div>}
            <div className="absolute right-3 top-3 flex flex-col gap-1">
              <button aria-label="Zoom avanti" className="rounded bg-white px-3 py-1 text-xl text-slate-900 shadow" onClick={() => setZoom(z => limit(z + 1, 5, 17))}>+</button>
              <button aria-label="Zoom indietro" className="rounded bg-white px-3 py-1 text-xl text-slate-900 shadow" onClick={() => setZoom(z => limit(z - 1, 5, 17))}>−</button>
              <button className="rounded bg-white px-2 py-1 text-xs text-slate-900 shadow" onClick={() => { setCenter(initial); setZoom(8); }}>Vista iniziale</button>
            </div>
            <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer" className="absolute bottom-0 right-0 bg-white/90 px-1 text-[10px] text-slate-800">© OpenStreetMap contributors</a>
          </div>
          {active && <article className="mt-4 rounded-2xl border border-slate-800 bg-slate-900 p-5">
            <div className="flex items-start justify-between"><div><p className="text-xs text-sky-300">{cats.get(active.category_id)?.name}</p><h2 className="text-2xl font-bold">{active.name}</h2></div><button aria-label="Chiudi dettagli" onClick={() => setSelected(null)}><X size={20}/></button></div>
            <p className="mt-2 flex items-center gap-2 text-sm text-slate-300"><MapPin size={16}/>{[active.address, active.city].filter(Boolean).join(", ")}</p>
            {active.approximate && <p className="mt-1 text-xs text-amber-300">Posizione indicativa. Verifica il civico prima del sopralluogo.</p>}
            <p className="mt-3 whitespace-pre-wrap text-sm">{active.notes}</p>
            <div className="mt-3 flex flex-wrap gap-4 text-sm">
              {[["Sito", active.website], ["Fonte", active.source_url]].map(([label, url]) => /^https?:\/\//i.test(url) ? <a key={label} href={url} target="_blank" rel="noreferrer" className="text-sky-300 underline">{label}</a> : null)}
              {isAdmin && <><button className="inline-flex items-center gap-1 text-sky-300" onClick={() => { setDraft({ ...active }); setPlacing(false); }}><Pencil size={15}/> Modifica</button>
                <button className="inline-flex items-center gap-1 text-red-300" onClick={async () => { if (confirm("Eliminare il waypoint?") && await change("delete-point", { id: active.id })) setSelected(null); }}><Trash2 size={15}/> Elimina</button></>}
            </div>
          </article>}
        </section>
      </div>
      {draft && !placing && <div className="fixed inset-0 z-30 flex items-center justify-center bg-black/70 p-4">
        <form onSubmit={save} className="max-h-[90vh] w-full max-w-xl overflow-auto rounded-2xl border border-slate-700 bg-slate-900 p-5">
          <h2 className="mb-4 text-xl font-bold">{draft.id ? "Modifica waypoint" : "Nuovo waypoint"}</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            {(["name","city","address","website","source_url"] as const).map(k => <label key={k} className="text-sm">{({ name: "Nome", city: "Città", address: "Indirizzo", website: "Sito web", source_url: "Fonte" })[k]}
              <input required={k === "name" || k === "city"} type={k === "website" || k === "source_url" ? "url" : "text"} value={draft[k]} onChange={e => setDraft({ ...draft, [k]: e.target.value })} className="mt-1 block w-full rounded bg-slate-800 p-2"/></label>)}
            <label className="text-sm">Categoria<select required value={draft.category_id} onChange={e => setDraft({ ...draft, category_id: e.target.value })} className="mt-1 block w-full rounded bg-slate-800 p-2">{data.categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
            {(["lat","lng"] as const).map(k => <label key={k} className="text-sm">{k === "lat" ? "Latitudine" : "Longitudine"}<input required type="number" step="any" min={k === "lat" ? -85 : -180} max={k === "lat" ? 85 : 180} value={draft[k]} onChange={e => setDraft({ ...draft, [k]: Number(e.target.value), approximate: false })} className="mt-1 block w-full rounded bg-slate-800 p-2"/></label>)}
            <label className="text-sm sm:col-span-2">Appunti<textarea value={draft.notes} onChange={e => setDraft({ ...draft, notes: e.target.value })} className="mt-1 block w-full rounded bg-slate-800 p-2"/></label>
          </div>
          {error && <p className="mt-2 text-red-300">{error}</p>}
          <div className="mt-4 flex flex-wrap gap-3"><button type="button" className="text-sky-300" onClick={() => { setCenter([draft.lat, draft.lng]); setZoom(12); setPlacing(true); }}>Posiziona sulla mappa</button>
            <button disabled={busy} className="rounded bg-sky-500 px-4 py-2 font-semibold text-slate-950">Salva</button>
            <button type="button" onClick={() => setDraft(null)}>Annulla</button></div>
        </form>
      </div>}
    </div>
  </main>;
}

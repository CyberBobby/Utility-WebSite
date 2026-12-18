import { readLocal, writeLocal, exportLocal } from "./localStore";
import { useEffect, useMemo, useRef, useState } from "react";

type Category = { id: string; name: string; color: string };
type Point = { id: string; name: string; category_id: string; city: string; address: string; lat: number; lng: number; website: string; notes: string; source_url: string; approximate: boolean };
type Data = { categories: Category[]; points: Point[] };
type Props = { username: string; password: string; isAdmin: boolean };
const functionUrl = "https://eswmpsrnadpmqdccgesq.supabase.co/functions/v1/interactive-map";
const anonKey = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImVzd21wc3JuYWRwbXFkY2NnZXNxIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTc2MTU3NjUsImV4cCI6MjExMzE5MTc2NX0.5Vyk8cwzgyUyeRgyFjGyJTvsmC02VY8EayZ19dIgOVE";
const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));
function project(lat: number, lng: number, zoom: number): [number, number] {
  const size = 256 * 2 ** zoom;
  const s = Math.sin(clamp(lat, -85.0511, 85.0511) * Math.PI / 180);
  return [(lng + 180) / 360 * size, (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * size];
}
function unproject(x: number, y: number, zoom: number): [number, number] {
  const size = 256 * 2 ** zoom;
  return [clamp(Math.atan(Math.sinh(Math.PI * (1 - 2 * y / size))) * 180 / Math.PI, -85, 85), ((x / size * 360) % 360 + 360) % 360 - 180];
}
const blank = (): Omit<Point, "id"> => ({ name: "", category_id: "", city: "", address: "", lat: 45.45, lng: 9.1, website: "", notes: "", source_url: "", approximate: false });

export default function InteractiveMap({ username, password, isAdmin }: Props) {
  const [data, setData] = useState<Data>({ categories: [], points: [] });
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [localMode, setLocalMode] = useState(false);
  const [filter, setFilter] = useState("");
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const [group, setGroup] = useState<string[]>([]);
  const [center, setCenter] = useState<[number, number]>([45.45, 9.1]);
  const [zoom, setZoom] = useState(8);
  const [size, setSize] = useState({ width: 800, height: 480 });
  const [editing, setEditing] = useState<(Omit<Point, "id"> & { id?: string }) | null>(null);
  const [placing, setPlacing] = useState(false);
  const [categoryName, setCategoryName] = useState("");
  const [categoryColor, setCategoryColor] = useState("#38bdf8");
  const [busy, setBusy] = useState(false);
  const mapRef = useRef<HTMLDivElement>(null);
  useEffect(() => { if (placing) mapRef.current?.scrollIntoView({ behavior: "smooth", block: "center" }); }, [placing]);
  const drag = useRef<{ x: number; y: number; cx: number; cy: number; moved: boolean } | null>(null);
  const auth = { username, password };
  async function request(action: string, extra: Record<string, unknown> = {}) {
    if (localMode) {
      if (action === "list") return readLocal(username);
      writeLocal(username, action, extra); return { success: true };
    }
    const response = await fetch(functionUrl, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${anonKey}`, apikey: anonKey }, body: JSON.stringify({ ...auth, action, ...extra }) });
    const result = await response.json().catch(() => ({ error: "Risposta non valida" }));
    if (!response.ok) throw new Error(result.error || `Errore ${response.status}`);
    return result;
  }
  async function load() {
    setLoading(true); setError("");
    try { setData(await request("list") as Data); }
    catch (e) { setError(e instanceof Error ? e.message : "Errore caricamento"); }
    finally { setLoading(false); }
  }
  useEffect(() => { void load(); }, [username, password, localMode]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const el = mapRef.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setSize({ width: el.clientWidth, height: el.clientHeight }));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const categories = useMemo(() => new Map(data.categories.map(c => [c.id, c])), [data.categories]);
  const visible = useMemo(() => data.points.filter(p => (!filter || p.category_id === filter) && [p.name, p.city, p.address, p.notes].join(" ").toLowerCase().includes(query.toLowerCase().trim())), [data.points, filter, query]);
  const current = data.points.find(p => p.id === selected);
  const markerGroups = useMemo(() => {
    const groups = new Map<string, Point[]>();
    for (const p of visible) {
      const key = `${p.lat},${p.lng}`;
      groups.set(key, [...(groups.get(key) ?? []), p]);
    }
    return [...groups.values()];
  }, [visible]);
  const [cx, cy] = project(...center, zoom);
  const left = cx - size.width / 2, top = cy - size.height / 2;
  const tiles: { x: number; y: number; px: number; py: number }[] = [];
  for (let x = Math.floor(left / 256); x <= Math.floor((left + size.width) / 256); x++) {
    for (let y = Math.floor(top / 256); y <= Math.floor((top + size.height) / 256); y++) {
      if (y >= 0 && y < 2 ** zoom) tiles.push({ x: ((x % 2 ** zoom) + 2 ** zoom) % 2 ** zoom, y, px: x * 256 - left, py: y * 256 - top });
    }
  }
  function focus(p: Point) { setGroup([]); setSelected(p.id); setCenter([p.lat, p.lng]); setZoom(p.approximate ? 11 : 14); }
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
    if (!d || d.moved || !placing || !editing) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const [lat, lng] = unproject(left + e.clientX - rect.left, top + e.clientY - rect.top, zoom);
    setEditing({ ...editing, lat: +lat.toFixed(6), lng: +lng.toFixed(6), approximate: false });
    setPlacing(false);
  }
  async function mutate(action: string, extra: Record<string, unknown>) {
    setBusy(true); setError("");
    try { await request(action, extra); await load(); return true; }
    catch (e) { setError(e instanceof Error ? e.message : "Operazione fallita"); return false; }
    finally { setBusy(false); }
  }
  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (editing && await mutate("save-point", { point: editing })) { setEditing(null); setPlacing(false); }
  }
  function edit(p?: Point) { setEditing(p ? { ...p } : { ...blank(), category_id: data.categories[0]?.id ?? "" }); setPlacing(false); }
  return <section className="mt-12 text-slate-100">
    <div className="flex flex-wrap items-start justify-between gap-4 mb-5">
      <div><h2 className="text-2xl font-bold">Interactive Map</h2><p className="text-slate-400 text-sm">Location e partner · Lombardia e Piemonte</p></div>
      {isAdmin && <button className="rounded-lg bg-blue-600 px-4 py-2" onClick={() => edit()} disabled={!data.categories.length}>+ Nuovo waypoint</button>}
    </div>
    {error && <div role="alert" className="mb-4 rounded-lg bg-red-950 p-3 text-red-200">{error} <button className="underline" onClick={load}>Ricarica</button> {!localMode && <button className="underline ml-2" onClick={() => setLocalMode(true)}>Usa archivio locale</button>}</div>}
    {localMode && <div className="mb-4 rounded-lg bg-amber-950 p-3 text-amber-200 text-sm">Archivio locale su questo browser. Le modifiche non sono condivise. <button className="underline" onClick={() => exportLocal(username)}>Esporta JSON</button> · <button className="underline" onClick={() => setLocalMode(false)}>Torna al database</button></div>}
    <div className="grid gap-3 sm:grid-cols-2 mb-4">
      <input aria-label="Cerca waypoint" placeholder="Cerca nome, città o appunti" value={query} onChange={e => setQuery(e.target.value)} className="rounded-lg bg-slate-800 border border-slate-600 px-3 py-2" />
      <select aria-label="Categoria" value={filter} onChange={e => setFilter(e.target.value)} className="rounded-lg bg-slate-800 border border-slate-600 px-3 py-2">
        <option value="">Tutte le categorie</option>{data.categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
      </select>
    </div>
    {placing && <p className="mb-2 text-amber-300">Seleziona sulla mappa la posizione del waypoint. <button className="underline" onClick={() => setPlacing(false)}>Annulla</button></p>}
    <div ref={mapRef} className={`relative overflow-hidden rounded-xl border border-slate-600 bg-slate-700 h-[460px] sm:h-[540px] touch-none select-none ${placing ? "cursor-crosshair" : "cursor-grab"}`}
      onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => { drag.current = null; }}>
      {tiles.map(t => <img key={`${zoom}/${t.x}/${t.y}/${t.px}`} alt="" draggable={false} src={`https://tile.openstreetmap.org/${zoom}/${t.x}/${t.y}.png`} className="absolute max-w-none pointer-events-none" style={{ left: t.px, top: t.py, width: 256, height: 256 }} />)}
      {markerGroups.map(points => {
        const p = points[0];
        const [x, y] = project(p.lat, p.lng, zoom);
        const px = x - left, py = y - top;
        if (px < -15 || py < -15 || px > size.width + 15 || py > size.height + 15) return null;
        return <button key={p.id} title={points.length > 1 ? `${points.length} waypoint` : `${p.name}${p.approximate ? " · posizione indicativa" : ""}`} aria-label={points.length > 1 ? `${points.length} waypoint` : p.name} onClick={() => points.length > 1 ? setGroup(points.map(item => item.id)) : focus(p)}
          className={`absolute rounded-full border-2 border-white shadow-lg ${selected === p.id ? "ring-4 ring-yellow-300" : ""}`}
          style={{ left: px, top: py, width: points.length > 1 ? 32 : 18, height: points.length > 1 ? 32 : 18, transform: "translate(-50%, -50%)", backgroundColor: points.length > 1 ? "#2563eb" : categories.get(p.category_id)?.color ?? "#64748b" }}>{points.length > 1 ? points.length : ""}</button>;
      })}
      {!!group.length && <div className="absolute left-3 top-3 max-h-64 overflow-auto rounded-lg bg-slate-900 p-3 shadow-xl">
        <button className="block text-xs text-blue-300 mb-2" onClick={() => setGroup([])}>Chiudi elenco ×</button>
        {data.points.filter(p => group.includes(p.id)).map(p => <button key={p.id} className="block text-left text-sm py-1" onClick={() => focus(p)}>{p.name}</button>)}
      </div>}
      <div className="absolute top-3 right-3 flex flex-col gap-1">
        <button aria-label="Ingrandisci" className="bg-white text-slate-900 rounded px-3 py-1 text-xl shadow" onClick={() => setZoom(z => clamp(z + 1, 5, 17))}>+</button>
        <button aria-label="Riduci" className="bg-white text-slate-900 rounded px-3 py-1 text-xl shadow" onClick={() => setZoom(z => clamp(z - 1, 5, 17))}>−</button>
        <button className="bg-white text-slate-900 rounded px-2 py-1 text-xs shadow" onClick={() => { setCenter([45.45, 9.1]); setZoom(8); }}>Nord Italia</button>
      </div>
      <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer" className="absolute bottom-0 right-0 bg-white/90 text-slate-800 text-[10px] px-1">© OpenStreetMap contributors</a>
    </div>
    <div className="flex flex-wrap gap-3 my-4 text-xs text-slate-300">{data.categories.map(c => <span key={c.id} className="flex items-center gap-1.5"><i className="w-3 h-3 rounded-full" style={{ backgroundColor: c.color }} />{c.name}</span>)}</div>
    <div className="grid gap-4 lg:grid-cols-2">
      <div className="rounded-xl bg-slate-800/60 p-4 max-h-96 overflow-auto">
        <h3 className="font-semibold mb-3">{loading ? "Caricamento…" : `Waypoint (${visible.length})`}</h3>
        {!loading && !visible.length && <p className="text-sm text-slate-400">Nessun punto corrispondente.</p>}
        {visible.map(p => <button key={p.id} onClick={() => focus(p)} className={`block w-full text-left p-2 rounded-lg mb-1 ${selected === p.id ? "bg-blue-900" : "hover:bg-slate-700"}`}>
          <span className="font-medium">{p.name}</span><span className="block text-xs text-slate-400">{categories.get(p.category_id)?.name} · {p.city}</span>
        </button>)}
      </div>
      <div className="rounded-xl bg-slate-800/60 p-4">
        {current ? <><h3 className="text-xl font-semibold">{current.name}</h3>
          <p className="text-sm text-slate-400">{categories.get(current.category_id)?.name} · {current.city}</p>
          <p className="mt-2">{current.address}</p>
          {current.approximate && <p className="text-amber-300 text-xs mt-1">Posizione indicativa a livello di città. Verificare e aggiornare.</p>}
          <p className="mt-3 whitespace-pre-wrap text-sm">{current.notes}</p>
          {[["Sito", current.website], ["Fonte", current.source_url]].map(([label, url]) => url && /^https?:\/\//i.test(url) ? <a key={label} href={url} target="_blank" rel="noreferrer" className="inline-block mr-4 mt-3 text-blue-300 underline">{label}</a> : null)}
          {isAdmin && <div className="flex gap-3 mt-4"><button className="text-blue-300" onClick={() => edit(current)}>Modifica</button>
            <button className="text-red-300" disabled={busy} onClick={async () => { if (confirm("Eliminare questo waypoint?") && await mutate("delete-point", { id: current.id })) setSelected(null); }}>Elimina</button></div>}
        </> : <p className="text-slate-400 text-sm">Seleziona un punto sulla mappa o nell’elenco per vedere i dettagli.</p>}
      </div>
    </div>
    {editing && <form onSubmit={save} className="mt-4 rounded-xl bg-slate-800 p-4 grid gap-3 sm:grid-cols-2">
      <h3 className="sm:col-span-2 font-semibold">{editing.id ? "Modifica waypoint" : "Nuovo waypoint"}</h3>
      {(["name", "city", "address", "website", "source_url"] as const).map(k => <label key={k} className="text-sm">{({ name: "Nome", city: "Città", address: "Indirizzo", website: "Sito web", source_url: "Fonte" })[k]}
        <input required={k === "name" || k === "city"} type={k === "website" || k === "source_url" ? "url" : "text"} value={editing[k]} onChange={e => setEditing({ ...editing, [k]: e.target.value })} className="block w-full rounded bg-slate-900 px-2 py-1" /></label>)}
      <label className="text-sm">Categoria<select required value={editing.category_id} onChange={e => setEditing({ ...editing, category_id: e.target.value })} className="block w-full rounded bg-slate-900 px-2 py-1">{data.categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
      {(["lat", "lng"] as const).map(k => <label key={k} className="text-sm">{k === "lat" ? "Latitudine" : "Longitudine"}<input type="number" step="any" required min={k === "lat" ? -85 : -180} max={k === "lat" ? 85 : 180} value={editing[k]} onChange={e => setEditing({ ...editing, [k]: Number(e.target.value), approximate: false })} className="block w-full rounded bg-slate-900 px-2 py-1" /></label>)}
      <label className="sm:col-span-2 text-sm">Appunti<textarea value={editing.notes} onChange={e => setEditing({ ...editing, notes: e.target.value })} className="block w-full rounded bg-slate-900 px-2 py-1" /></label>
      <div className="sm:col-span-2 flex flex-wrap gap-3"><button type="button" className="text-blue-300" onClick={() => { setCenter([editing.lat, editing.lng]); setZoom(12); setPlacing(true); }}>Posiziona sulla mappa</button>
        <button type="submit" disabled={busy || placing} className="rounded bg-blue-600 px-4 py-2">Salva</button>
        <button type="button" onClick={() => { setEditing(null); setPlacing(false); }}>Annulla</button></div>
    </form>}
    {isAdmin && <form className="mt-4 flex flex-wrap items-center gap-2" onSubmit={async e => { e.preventDefault(); if (await mutate("create-category", { name: categoryName, color: categoryColor })) setCategoryName(""); }}>
      <input required placeholder="Nuova categoria" value={categoryName} onChange={e => setCategoryName(e.target.value)} className="rounded bg-slate-800 px-3 py-2" />
      <input type="color" aria-label="Colore categoria" value={categoryColor} onChange={e => setCategoryColor(e.target.value)} />
      <button disabled={busy} className="rounded bg-slate-700 px-3 py-2">Aggiungi categoria</button>
    </form>}
    {isAdmin && <details className="mt-4 text-sm"><summary className="cursor-pointer">Gestisci categorie</summary>
      {data.categories.map(c => <div key={c.id} className="flex items-center justify-between max-w-md py-2"><span>{c.name}</span>
        <button className="text-red-300" disabled={busy || data.points.some(p => p.category_id === c.id)} onClick={async () => {
          if (confirm(`Eliminare la categoria ${c.name}?`)) { await mutate("delete-category", { id: c.id }); if (filter === c.id) setFilter(""); }
        }}>Elimina</button></div>)}
    </details>}
  </section>;
}

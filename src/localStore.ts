import { seed } from "./mapSeed";

type Store = typeof seed;
const key = (username: string) => `utility-interactive-map:v1:${username}`;
export function readLocal(username: string): Store {
  const raw = localStorage.getItem(key(username));
  if (!raw) return structuredClone(seed);
  const parsed = JSON.parse(raw);
  if (!Array.isArray(parsed.categories) || !Array.isArray(parsed.points)) throw new Error("Archivio locale non valido");
  return parsed as Store;
}
export function writeLocal(username: string, action: string, body: Record<string, unknown>) {
  const data = readLocal(username);
  if (action === "create-category") {
    const name = String(body.name ?? "").trim(), color = String(body.color ?? "");
    if (!name || data.categories.some(c => c.name.toLowerCase() === name.toLowerCase())) throw new Error("Categoria non valida o già presente");
    data.categories.push({ id: crypto.randomUUID(), name, color });
  } else if (action === "delete-category") {
    if (data.points.some(p => p.category_id === body.id)) throw new Error("Sposta prima i waypoint");
    data.categories = data.categories.filter(c => c.id !== body.id);
  } else if (action === "delete-point") {
    data.points = data.points.filter(p => p.id !== body.id);
  } else if (action === "save-point") {
    const point = body.point as Store["points"][number];
    if (!point.name || !point.city || !data.categories.some(c => c.id === point.category_id)) throw new Error("Waypoint non valido");
    if (point.id) data.points = data.points.map(p => p.id === point.id ? point : p);
    else data.points.push({ ...point, id: crypto.randomUUID() });
  } else throw new Error("Operazione sconosciuta");
  localStorage.setItem(key(username), JSON.stringify(data));
}
export function exportLocal(username: string) {
  const blob = new Blob([JSON.stringify(readLocal(username), null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = "interactive-map.json"; a.click(); URL.revokeObjectURL(url);
}

import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
};
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
const str = (v: unknown, max = 500) => typeof v === "string" ? v.trim().slice(0, max) : "";
const validId = (v: unknown) => typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const validUrl = (v: string) => !v || /^https?:\/\/[^\s]+$/i.test(v);

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  if (req.method !== "POST") return reply({ error: "Metodo non consentito" }, 405);
  try {
    if (Number(req.headers.get("content-length") || 0) > 20000) return reply({ error: "Richiesta troppo grande" }, 413);
    const body = await req.json();
    const username = str(body.username, 200);
    const password = typeof body.password === "string" ? body.password : "";
    if (!username || !password || password.length > 1000) return reply({ error: "Accesso negato" }, 401);
    // Bridge to the existing portal login. Credentials are verified and never stored here.
    const auth = await fetch("https://tyhmkmgdqvhxqkzkwsim.supabase.co/functions/v1/access-manager?action=login", {
      method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InR5aG1rbWdkcXZoeHFremt3c2ltIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODU2NjE4MzYsImV4cCI6MjEwMTIzNzgzNn0.QLobiWCRRZtKWGI2cgqJpHnsDm_7gzlbl544HjBSK2E", apikey: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InR5aG1rbWdkcXZoeHFremt3c2ltIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODU2NjE4MzYsImV4cCI6MjEwMTIzNzgzNn0.QLobiWCRRZtKWGI2cgqJpHnsDm_7gzlbl544HjBSK2E" },
      body: JSON.stringify({ username, password }),
    });
    if (!auth.ok) return reply({ error: "Accesso negato" }, 401);
    const session = await auth.json();
    if (!session.user?.id) return reply({ error: "Accesso negato" }, 401);
    const user = { is_admin: session.user.isAdmin === true };
    if (body.action === "list") {
      const categories = await db.from("map_categories").select("*").order("name");
      if (categories.error) return reply({ error: "Categorie non disponibili." }, 500);
      const points: unknown[] = [];
      const pageSize = 1000;
      for (let offset = 0; ; offset += pageSize) {
        const page = await db.from("map_waypoints").select("*")
          .order("name").order("id").range(offset, offset + pageSize - 1);
        if (page.error) return reply({ error: "Database mappa non disponibile." }, 500);
        points.push(...page.data);
        if (page.data.length < pageSize) break;
      }
      return reply({ categories: categories.data, points });
    }
    if (!user.is_admin) return reply({ error: "Operazione riservata agli amministratori" }, 403);
    if (body.action === "create-category") {
      const name = str(body.name, 80), color = str(body.color, 7);
      if (!name || !/^#[0-9a-f]{6}$/i.test(color)) return reply({ error: "Categoria non valida" }, 400);
      const { error } = await db.from("map_categories").insert({ name, color });
      if (error) return reply({ error: error.code === "23505" ? "Categoria già presente" : "Salvataggio fallito" }, 400);
      return reply({ success: true });
    }
    if (body.action === "delete-category") {
      if (!validId(body.id)) return reply({ error: "ID non valido" }, 400);
      const { error } = await db.from("map_categories").delete().eq("id", body.id);
      if (error) return reply({ error: "Sposta prima i waypoint della categoria" }, 409);
      return reply({ success: true });
    }
    if (body.action === "delete-point") {
      if (!validId(body.id)) return reply({ error: "ID non valido" }, 400);
      const { error } = await db.from("map_waypoints").delete().eq("id", body.id);
      if (error) return reply({ error: "Eliminazione fallita" }, 400);
      return reply({ success: true });
    }
    if (body.action === "save-point") {
      const p = body.point ?? {};
      const point = {
        name: str(p.name, 200), category_id: p.category_id, city: str(p.city, 120),
        address: str(p.address, 300), lat: p.lat, lng: p.lng,
        website: str(p.website, 1000), source_url: str(p.source_url, 1000),
        notes: str(p.notes, 4000), approximate: p.approximate === true,
        updated_at: new Date().toISOString(),
      };
      if (!point.name || !point.city || !validId(point.category_id) ||
        typeof point.lat !== "number" || !Number.isFinite(point.lat) || Math.abs(point.lat) > 85 ||
        typeof point.lng !== "number" || !Number.isFinite(point.lng) || Math.abs(point.lng) > 180 ||
        !validUrl(point.website) || !validUrl(point.source_url)) return reply({ error: "Dati waypoint non validi" }, 400);
      if (p.id && !validId(p.id)) return reply({ error: "ID non valido" }, 400);
      const result = p.id ? await db.from("map_waypoints").update(point).eq("id", p.id) : await db.from("map_waypoints").insert(point);
      if (result.error) return reply({ error: "Salvataggio fallito. Verifica la categoria." }, 400);
      return reply({ success: true });
    }
    return reply({ error: "Azione sconosciuta" }, 400);
  } catch {
    return reply({ error: "Richiesta non valida" }, 400);
  }
});

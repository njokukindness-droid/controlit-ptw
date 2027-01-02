// Supabase Edge Function: owner-admin
// Lets ONLY the platform owner manage organisations, users and API keys.
// The secret key stays on the server. The browser sends the owner's login token.
//
// Secrets to set (Edge Functions -> Secrets):
//   SERVICE_ROLE_KEY  the project's secret key (sb_secret_...) - already used by create-user
//   OWNER_EMAIL       the owner's login email (only this account is allowed)
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";

const SUPABASE_URL = "https://sguptjhsfyygwazmxfpk.supabase.co";
const SECRET_KEY = Deno.env.get("SERVICE_ROLE_KEY") ?? "";
const OWNER_EMAIL = (Deno.env.get("OWNER_EMAIL") ?? "").trim().toLowerCase();
const ALLOWED_TABLES = ["organisations", "profiles", "permits"];
const ALLOWED_METHODS = ["GET", "POST", "PATCH", "DELETE"];
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (o: unknown, status = 200) =>
  new Response(JSON.stringify(o), { status, headers: { ...cors, "Content-Type": "application/json" } });

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    if (!SECRET_KEY || !OWNER_EMAIL) return json({ error: "Function is not configured" }, 500);

    // 1. Who is calling? Ask Supabase to validate their login token.
    const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
    if (!token) return json({ error: "Not signed in" }, 401);
    const who = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
      headers: { apikey: SECRET_KEY, Authorization: `Bearer ${token}` },
    });
    if (!who.ok) return json({ error: "Not signed in" }, 401);
    const me = await who.json();
    if (String(me?.email ?? "").toLowerCase() !== OWNER_EMAIL) return json({ error: "Not allowed" }, 403);

    // 2. Do what the owner asked.
    const body = await req.json();
    const admin = { "Content-Type": "application/json", apikey: SECRET_KEY, Authorization: `Bearer ${SECRET_KEY}` };

    if (body.action === "rest") {
      const method = String(body.method ?? "GET").toUpperCase();
      if (!ALLOWED_TABLES.includes(body.table) || !ALLOWED_METHODS.includes(method)) return json({ error: "Not allowed" }, 400);
      const q = String(body.query ?? "");
      const r = await fetch(`${SUPABASE_URL}/rest/v1/${body.table}${q ? "?" + q : ""}`, {
        method,
        headers: { ...admin, Prefer: "return=representation" },
        body: method === "GET" || method === "DELETE" ? undefined : JSON.stringify(body.data ?? {}),
      });
      const text = await r.text();
      return new Response(text || "[]", { status: r.status, headers: { ...cors, "Content-Type": "application/json" } });
    }
    if (body.action === "createUser") {
      const r = await fetch(`${SUPABASE_URL}/auth/v1/admin/users`, {
        method: "POST", headers: admin,
        body: JSON.stringify({ email: body.email, password: body.password, email_confirm: true }),
      });
      return json(await r.json(), r.status);
    }
    if (body.action === "deleteUser") {
      if (!/^[0-9a-f-]{36}$/i.test(String(body.userId ?? ""))) return json({ error: "Bad id" }, 400);
      const r = await fetch(`${SUPABASE_URL}/auth/v1/admin/users/${body.userId}`, { method: "DELETE", headers: admin });
      return json({ ok: r.ok }, r.ok ? 200 : r.status);
    }
    return json({ error: "Unknown action" }, 400);
  } catch (err) {
    return json({ error: String(err) }, 500);
  }
});

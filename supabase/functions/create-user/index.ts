// Supabase Edge Function: create-user
// Creates a login for a new team member. Only a signed-in organisation admin
// (or the platform owner) may call it. The secret key never reaches the browser.
//
// Secrets: SERVICE_ROLE_KEY (secret key), OWNER_EMAIL (optional, owner's email)
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";

const SUPABASE_URL = "https://sguptjhsfyygwazmxfpk.supabase.co";
const SECRET_KEY = Deno.env.get("SERVICE_ROLE_KEY") ?? "";
const OWNER_EMAIL = (Deno.env.get("OWNER_EMAIL") ?? "").trim().toLowerCase();

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (o: unknown, status = 200) =>
  new Response(JSON.stringify(o), { status, headers: { ...cors, "Content-Type": "application/json" } });

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
    if (!token) return json({ error: "Not signed in" }, 401);
    const who = await fetch(`${SUPABASE_URL}/auth/v1/user`, { headers: { apikey: SECRET_KEY, Authorization: `Bearer ${token}` } });
    if (!who.ok) return json({ error: "Not signed in" }, 401);
    const me = await who.json();

    // Allowed: the platform owner, or an active organisation admin.
    let allowed = !!OWNER_EMAIL && String(me?.email ?? "").toLowerCase() === OWNER_EMAIL;
    if (!allowed) {
      const p = await fetch(`${SUPABASE_URL}/rest/v1/profiles?id=eq.${me.id}&select=role,active`, {
        headers: { apikey: SECRET_KEY, Authorization: `Bearer ${SECRET_KEY}` },
      });
      const rows = p.ok ? await p.json() : [];
      allowed = Array.isArray(rows) && rows[0]?.role === "admin" && rows[0]?.active !== false;
    }
    if (!allowed) return json({ error: "Not allowed" }, 403);

    const { email, password } = await req.json();
    if (!email || !password) return json({ error: "email and password required" }, 400);
    const res = await fetch(`${SUPABASE_URL}/auth/v1/admin/users`, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: SECRET_KEY, Authorization: `Bearer ${SECRET_KEY}` },
      body: JSON.stringify({ email, password, email_confirm: true }),
    });
    return json(await res.json(), res.status);
  } catch (err) {
    return json({ error: String(err) }, 500);
  }
});

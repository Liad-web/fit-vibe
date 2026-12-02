
// ---------------- server ----------------
import webpush from "npm:web-push@3.6.7";
import { createClient } from "npm:@supabase/supabase-js@2.57.4";

const APP_URL = "https://liad-web.github.io/fit-vibe/";

Deno.serve(async () => {
  const db = createClient(Deno.env.get("SUPABASE_URL"), Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"), { auth: { persistSession: false } });

  // Keys for signing reminders: created once, kept in private_config.
  const { data: cfg, error: cfgErr } = await db.from("private_config").select("key,value").in("key", ["vapid_public", "vapid_private"]);
  if (cfgErr) return Response.json({ ok: false, error: "private_config: " + cfgErr.message }, { status: 500 });
  let pub = (cfg || []).find(r => r.key === "vapid_public")?.value, priv = (cfg || []).find(r => r.key === "vapid_private")?.value;
  if (!pub || !priv) {
    const k = webpush.generateVAPIDKeys(); pub = k.publicKey; priv = k.privateKey;
    const { error: upErr } = await db.from("private_config").upsert([{ key: "vapid_public", value: pub }, { key: "vapid_private", value: priv }]);
    if (upErr) return Response.json({ ok: false, error: "save keys: " + upErr.message }, { status: 500 });
  }
  webpush.setVapidDetails(APP_URL, pub, priv);

  const now = israelNow();
  const { data: subs, error: subErr } = await db.from("push_subs").select("endpoint,user_id,p256dh,auth");
  if (subErr) return Response.json({ ok: false, error: "push_subs: " + subErr.message }, { status: 500 });
  if (!subs || !subs.length) return Response.json({ ok: true, sent: 0, note: "no subscribers" });
  const ids = [...new Set(subs.map(s => s.user_id))];
  const [{ data: profs }, { data: days }, { data: logs }, { data: wis }] = await Promise.all([
    db.from("profiles").select("id,first_name,full_name,settings,status,role").in("id", ids),
    db.from("days").select("user_id,meals,workouts,water").eq("date", now.day).in("user_id", ids),
    db.from("push_log").select("user_id,kind").eq("day", now.day).in("user_id", ids),
    db.from("weighins").select("user_id,date,data").in("user_id", ids).order("date", { ascending: false }),
  ]);
  let sent = 0;
  for (const p of profs || []) {
    if (p.status && p.status !== "approved" && p.role !== "coach") continue;
    const day = (days || []).find(d => d.user_id === p.id) || null;
    const kinds = new Set((logs || []).filter(l => l.user_id === p.id).map(l => l.kind));
    const w = (wis || []).find(x => x.user_id === p.id);
    const msg = decide({ profile: p, day, weightKg: w && w.data && w.data.weight, now, sentKinds: kinds });
    if (!msg) continue;
    // Claim the slot first so two overlapping runs never double-send.
    const { error: claim } = await db.from("push_log").insert({ user_id: p.id, day: now.day, kind: msg.kind });
    if (claim) continue;
    const payload = JSON.stringify({ title: msg.title, body: msg.body, url: APP_URL, tag: msg.kind });
    for (const s of subs.filter(x => x.user_id === p.id)) {
      try { await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 3600 }); sent++; }
      catch (e) { if (e && (e.statusCode === 404 || e.statusCode === 410)) await db.from("push_subs").delete().eq("endpoint", s.endpoint); }
    }
  }
  return Response.json({ ok: true, sent, at: now });
});

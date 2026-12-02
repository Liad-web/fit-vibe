// FIT&VIBE smart reminders (Supabase Edge Function: push-reminders). Generated from rules.js + main.part.js.
import webpush from "npm:web-push@3.6.7";
import { createClient } from "npm:@supabase/supabase-js@2.57.4";
// FIT&VIBE reminder rules. Pure logic (no network), shared by the server function and the tests.
// At most 3 reminders a day per client; each kind at most once a day; only inside its time window.

const MAX_PER_DAY = 3;

const r0 = n => Math.round(Number(n) || 0);

function isShake(meal) {
  if (/שייק/.test(String(meal.name || ""))) return true;
  return (meal.items || []).some(i => i.f === "shake" || i.f === "scoop" || /שייק/.test(String(i.name || "")));
}

// Israel local time pieces for a Date.
function israelNow(date = new Date()) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jerusalem", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(date).map(p => [p.type, p.value]));
  const hour = Number(parts.hour) % 24, minute = Number(parts.minute);
  return { day: `${parts.year}-${parts.month}-${parts.day}`, hour, minute, h: hour + minute / 60 };
}
function israelHour(ms) { return israelNow(new Date(ms)).h; }

function burn(w, kg) {
  if (w.kind === "run") return r0((Number(w.km) || 0) * kg);
  if (w.kind === "strength") { const met = Number(w.met) || 3.5; return r0((Number(w.minutes) || 0) * (met - 1) * 3.5 * kg / 200); }
  if (w.kind === "incline") { const v = (Number(w.speed) || 0) * 1000 / 60, g = (Number(w.incline) || 0) / 100; return r0((0.1 * v + 1.8 * v * g) * kg / 1000 * 5 * (Number(w.minutes) || 0)); }
  return 0;
}

const REMINDER_KINDS = ["morning", "water", "pace", "night"];

// profile: { first_name, full_name, settings }, day: { meals, workouts, water } or null, weightKg, sentKinds: Set of reminder kinds already sent today,
// coachName: the client's coach, so the reminder comes from a person and not from an app.
function decide({ profile, day, weightKg, now, sentKinds, coachName }) {
  const s = profile.settings || {};
  if (s.notify === false) return null;
  if (sentKinds.size >= MAX_PER_DAY) return null;
  const name = String(profile.first_name || profile.full_name || "").trim().split(/\s+/)[0] || "";
  const hi = name ? `${name}, ` : "";
  const coach = String(coachName || "").trim();
  const from = t => coach ? `${coach} 💬` : t;
  const meals = (day && day.meals) || [], workouts = (day && day.workouts) || [];
  const kg = Number(weightKg) || Number(s.weight) || 80;
  const eaten = meals.reduce((a, m) => a + (Number(m.kcal) || 0), 0);
  const ex = workouts.reduce((a, w) => a + burn(w, kg), 0);
  const budget = (Number(s.maintenance) || 2000) + ex - (Number(s.deficit) || 0);
  const h = now.h;
  const shakesOn = s.shakeReminders !== false;
  // Keep room for the night shake: daytime reminders only while fewer than 2 were sent.
  const roomForDay = sentKinds.size < MAX_PER_DAY - 1;

  // 1) Morning shake: 10:00-11:59, nothing shake-like logged yet today.
  if (shakesOn && h >= 10 && h < 12 && !sentKinds.has("morning") && !meals.some(isShake))
    return { kind: "morning", title: from("בוקר טוב ☀️"), body: coach ? `בוקר טוב${name ? " " + name : ""} ☀️ לא ראיתי עדיין את שייק הבוקר. שתית? תרשום, ואם לא, זה הזמן 💪` : `${hi}עוד לא נרשם שייק הבוקר. שתית? תרשום באפליקציה, ואם לא, זה הזמן 💪` };

  // 2) Water: 15:00-16:59, under half of the day's goal.
  if (roomForDay && h >= 15 && h < 17 && !sentKinds.has("water")) {
    const trainMin = workouts.reduce((a, w) => a + (w.kind === "run" ? 6 * (Number(w.km) || 0) : Number(w.minutes) || 0), 0);
    const goal = Math.max(6, Math.round((kg * 35 + trainMin * 10) / 250));
    const water = Number(day && day.water) || 0;
    if (water < goal / 2) return { kind: "water", title: from("💧 בדיקת מים"), body: `${hi}${coach ? "אני רואה ש" : ""}שתית ${water} מתוך ${goal} כוסות היום. כוס מים עכשיו? 💧` };
  }

  // 3) Pace: 18:00-19:59, clearly off pace (too little or almost out of room).
  if (roomForDay && h >= 18 && h < 20 && !sentKinds.has("pace") && budget > 0) {
    const left = budget - eaten;
    if (meals.length && eaten < budget * 0.4)
      return { kind: "pace", title: from("🍽️ מה עם ארוחה?"), body: `${hi}${coach ? "מה איתך? " : ""}אכלת היום רק כ-${r0(eaten)} קלוריות. גירעון גדול מדי פוגע בשריר ובמטבוליזם. כדאי ארוחת ערב מסודרת עם חלבון.` };
    if (left < -100)
      return { kind: "pace", title: from("שים לב לקצב"), body: `${hi}עברת היום את היעד ב-${r0(-left)} קלוריות. זה קורה. להמשך הערב: ירקות, מים, ואם בא לך הליכה קלה.` };
    if (left >= 0 && left < budget * 0.12)
      return { kind: "pace", title: from("שים לב לקצב"), body: `${hi}נשארו לך כ-${r0(left)} קלוריות להיום. ארוחת ערב קלה עם חלבון וירקות תסגור את היום בדיוק.` };
    if (!meals.length)
      return { kind: "pace", title: from("🍽️ עוד לא נרשמו ארוחות היום"), body: coach ? `${hi}מה איתך? לא ראיתי היום ארוחות. תרשום מה אכלת, ככה נראה יחד אם אתה בקצב.` : `${hi}רושמים מה אכלת היום? ככה אפשר לראות אם אתה בקצב.` };
  }

  // 4) Night shake: 22:00-23:29, no shake logged since 18:00.
  if (shakesOn && h >= 22 && h < 23.5 && !sentKinds.has("night")) {
    const eveningShake = meals.some(m => isShake(m) && m.t && israelHour(m.t) >= 18);
    if (!eveningShake) return { kind: "night", title: from("🌙 שייק לילה"), body: `${hi}${coach ? "לא ראיתי עדיין שייק לילה" : "עוד לא נרשם שייק הלילה"}. סוגרים את היום חזק 💪` };
  }
  return null;
}

// ---------------- server ----------------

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
    db.from("profiles").select("id,first_name,full_name,settings,status,role,coach_id").in("id", ids),
    db.from("days").select("user_id,meals,workouts,water").eq("date", now.day).in("user_id", ids),
    db.from("push_log").select("user_id,kind").eq("day", now.day).in("user_id", ids),
    db.from("weighins").select("user_id,date,data").in("user_id", ids).order("date", { ascending: false }),
  ]);
  const firstName = p => String((p && (p.first_name || p.full_name)) || "").trim().split(/\s+/)[0] || "";
  const names = {};
  const loadNames = async list => {
    const need = [...new Set(list.filter(id => id && !(id in names)))];
    if (!need.length) return;
    const { data } = await db.from("profiles").select("id,first_name,full_name").in("id", need);
    (data || []).forEach(p => names[p.id] = firstName(p));
  };
  await loadNames((profs || []).map(p => p.coach_id));

  let sent = 0;
  const push = async (userId, title, body, tag) => {
    const payload = JSON.stringify({ title, body, url: APP_URL, tag });
    for (const s of subs.filter(x => x.user_id === userId)) {
      try { await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 3600 }); sent++; }
      catch (e) { if (e && (e.statusCode === 404 || e.statusCode === 410)) await db.from("push_subs").delete().eq("endpoint", s.endpoint); }
    }
  };

  // 1) Smart reminders, in the coach's name.
  for (const p of profs || []) {
    if (p.status && p.status !== "approved" && p.role !== "coach") continue;
    const day = (days || []).find(d => d.user_id === p.id) || null;
    const kinds = new Set((logs || []).filter(l => l.user_id === p.id && REMINDER_KINDS.includes(l.kind)).map(l => l.kind));
    const w = (wis || []).find(x => x.user_id === p.id);
    const msg = decide({ profile: p, day, weightKg: w && w.data && w.data.weight, now, sentKinds: kinds, coachName: p.coach_id ? names[p.coach_id] : "" });
    if (!msg) continue;
    // Claim the slot first so two overlapping runs never double-send.
    const { error: claim } = await db.from("push_log").insert({ user_id: p.id, day: now.day, kind: msg.kind });
    if (claim) continue;
    await push(p.id, msg.title, msg.body, msg.kind);
  }

  const awake = now.h >= 8 && now.h < 22.5;   // never wake anyone up for a comment
  if (awake) {
    // 2) The coach replied (meal reaction or weigh-in feedback): tell the client.
    const since = new Date(Date.now() - 2 * 864e5).toISOString();
    const { data: fb } = await db.from("feedback").update({ pushed: true }).eq("pushed", false).gte("created", since).in("client_id", ids).select("client_id,coach_id,kind,emoji,body");
    await loadNames((fb || []).map(f => f.coach_id));
    const byClient = {};
    (fb || []).forEach(f => (byClient[f.client_id] = byClient[f.client_id] || []).push(f));
    for (const [cid, list] of Object.entries(byClient)) {
      const f = list[list.length - 1], coach = names[f.coach_id] || "המאמן";
      const body = f.kind === "weigh" ? `משוב על השקילה שלך: ${f.body || f.emoji}` : `${coach} הגיב/ה לארוחה שלך ${f.emoji || "🔥"}${f.body ? ": " + f.body : ""}`;
      await push(cid, `${coach} 💬`, list.length > 1 ? `${body} (ועוד ${list.length - 1})` : body, "coach-fb");
    }

    // 3) A client weighed in: tell their coach it's time for feedback (once per weigh-in).
    const coaches = (profs || []).filter(p => p.role === "coach").map(p => p.id);
    if (coaches.length) {
      const { data: cl } = await db.from("profiles").select("id,first_name,full_name,coach_id").in("coach_id", coaches).eq("status", "approved");
      const clIds = (cl || []).map(c => c.id);
      if (clIds.length) {
        const from = new Date(Date.now() - 864e5).toISOString();
        const [{ data: nw }, { data: done }] = await Promise.all([
          db.from("weighins").select("user_id,date").in("user_id", clIds).gte("updated", from),
          db.from("feedback").select("client_id,ref").eq("kind", "weigh").in("client_id", clIds),
        ]);
        const per = {};
        for (const wi of nw || []) {
          if ((done || []).some(d => d.client_id === wi.user_id && d.ref === wi.date)) continue;
          const c = cl.find(x => x.id === wi.user_id);
          const { error } = await db.from("push_log").insert({ user_id: c.coach_id, day: wi.date, kind: "wi:" + wi.user_id });
          if (error) continue;
          (per[c.coach_id] = per[c.coach_id] || []).push(firstName(c) || "לקוח");
        }
        for (const [coachId, who] of Object.entries(per))
          await push(coachId, "⚖️ שקילה חדשה", `${who.join(", ")} ${who.length > 1 ? "שקלו" : "שקל/ה"} עכשיו. זה הרגע למשוב אישי ממך 💬`, "coach-wi");
      }
    }
  }
  return Response.json({ ok: true, sent, at: now });
});

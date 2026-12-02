(function(){
const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const r0 = n => Math.round(Number(n) || 0);
const fmt = n => r0(n).toLocaleString("he-IL");
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2)).replace(/[^a-zA-Z0-9-]/g, "");
const pad = n => String(n).padStart(2, "0");
const dstr = d => d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
const todayStr = () => dstr(new Date());
const parseD = s => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
const addDays = (s, n) => { const d = parseD(s); d.setDate(d.getDate() + n); return dstr(d); };
const heDate = s => parseD(s).toLocaleDateString("he-IL", { weekday: "short", day: "numeric", month: "numeric" });
const sg = (n, dig = 1) => (n > 0 ? "+" : "") + n.toFixed(dig);
function tryLS(fn) { try { return fn(); } catch (e) { return null; } }

// Generic starting point for a new client (the coach adjusts per client). Marked as an estimate until they fill in their data.
const DEFAULTS = { sex: "m", weight: null, height: null, age: null, maintenance: 2000, deficit: 500, proteinTarget: 120, goalWeight: null, mealsPerDay: 5 };
const CFG = window.FV_CONFIG || {};
const S = { uid: null, name: "", username: "", email: "", phone: "", isOwner: false, settings: { ...DEFAULTS }, fstats: { counts: {}, last: {} }, coachNote: "", coach: null, feedback: [], weekTask: "", isAdmin: false, saved: [], days: {}, weighins: {}, date: todayStr(), tab: "today", wkKind: "strength" };

/* ---------- calculations ---------- */
function paceMin(p) { if (p == null || p === "") return null; const s = String(p).trim(); if (s.includes(":")) { const [m, sec] = s.split(":").map(Number); return m + (sec || 0) / 60; } const n = Number(s); return isFinite(n) && n > 0 ? n : null; }
function burn(w, kg) {
  kg = kg || 80;
  if (w.manual && w.kcal != null) return r0(w.kcal);
  if (w.kind === "run") return r0((Number(w.km) || 0) * kg);
  if (w.kind === "strength") { const met = Number(w.met) || 3.5; return r0((Number(w.minutes) || 0) * (met - 1) * 3.5 * kg / 200); }
  if (w.kind === "incline") { const v = (Number(w.speed) || 0) * 1000 / 60, g = (Number(w.incline) || 0) / 100; return r0((0.1 * v + 1.8 * v * g) * kg / 1000 * 5 * (Number(w.minutes) || 0)); }
  return 0;
}
function wkLabel(w) {
  if (w.kind === "run") { const pm = paceMin(w.pace); const dur = pm && w.km ? r0(pm * w.km) : null; return { t: "ריצה", i: "רץ", m: `${w.km || 0} ק״מ` + (w.pace ? ` · קצב ${w.pace}` : "") + (dur ? ` · ${dur} דק׳` : "") }; }
  if (w.kind === "strength") return { t: "אימון כוח", i: "כח", m: `${w.minutes || 0} דק׳` + (Number(w.met) === 5 ? " · עצים" : Number(w.met) === 2.5 ? " · קל" : "") };
  return { t: "הליכה בשיפוע", i: "שפ", m: `${w.minutes || 0} דק׳ · שיפוע ${w.incline || 0}% · ${w.speed || 0} קמ״ש` };
}
function weightOnC(ctx, date) { const ds = Object.keys(ctx.weighins).filter(d => d <= date).sort(); return ds.length ? Number(ctx.weighins[ds[ds.length - 1]].weight) : Number(ctx.settings.weight) || 80; }
function dayCalcC(ctx, date) {
  const day = ctx.days[date] || {}; const meals = day.meals || [], wks = day.workouts || []; const kg = weightOnC(ctx, date);
  const eaten = meals.reduce((a, m) => a + (Number(m.kcal) || 0), 0), prot = meals.reduce((a, m) => a + (Number(m.protein) || 0), 0);
  const ex = wks.reduce((a, w) => a + burn(w, kg), 0);
  const maint = Number(ctx.settings.maintenance) || 2150, def = Number(ctx.settings.deficit) || 0, budget = maint + ex - def;
  return { meals, wks, eaten, prot, ex, maint, def, budget, left: budget - eaten, actualDef: maint + ex - eaten };
}
const me = () => ({ settings: S.settings, days: S.days, weighins: S.weighins });
const dayCalc = d => dayCalcC(me(), d), weightOn = d => weightOnC(me(), d);
const METRICS = [
  { k: "weight", n: "משקל", u: "ק״ג", dig: 1, good: -1 }, { k: "bmi", n: "BMI", u: "", dig: 1, good: -1 }, { k: "fat", n: "אחוז שומן", u: "%", dig: 1, good: -1 },
  { k: "water", n: "אחוז מים", u: "%", dig: 1, good: 1 }, { k: "muscle", n: "מסת שריר", u: "ק״ג", dig: 1, good: 1 }, { k: "bmr", n: "מטבוליזם", u: "קק״ל", dig: 0, good: 1 }, { k: "visceral", n: "שומן ויסצרלי", u: "", dig: 1, good: -1 },
  { k: "waist", n: "מותניים", u: "ס״מ", dig: 1, good: -1, opt: 1 }, { k: "hips", n: "אגן", u: "ס״מ", dig: 1, good: -1, opt: 1 }, { k: "chest", n: "חזה", u: "ס״מ", dig: 1, good: 0, opt: 1 }, { k: "arm", n: "זרוע", u: "ס״מ", dig: 1, good: 0, opt: 1 }, { k: "thigh", n: "ירך", u: "ס״מ", dig: 1, good: -1, opt: 1 },
];
function series(ctx, key) {
  const h = Number(ctx.settings.height) || 0;
  return Object.keys(ctx.weighins).sort().map(d => { const w = ctx.weighins[d]; let v = key === "bmi" ? (h && w.weight ? w.weight / ((h / 100) ** 2) : null) : w[key]; v = v == null || v === "" ? null : Number(v); return { d, v }; }).filter(p => p.v != null && isFinite(p.v));
}
function weeklyRate(pts) {
  if (pts.length < 2) return null; const last = parseD(pts[pts.length - 1].d) / 864e5; const rec = pts.filter(p => last - parseD(p.d) / 864e5 <= 28); if (rec.length < 2) return null;
  const x = rec.map(p => parseD(p.d) / 864e5), y = rec.map(p => p.v); const mx = x.reduce((a, b) => a + b) / x.length, my = y.reduce((a, b) => a + b) / y.length; let n = 0, dn = 0; x.forEach((xi, i) => { n += (xi - mx) * (y[i] - my); dn += (xi - mx) ** 2; }); return dn > 0 ? n / dn * 7 : null;
}
function metricCards(ctx, sel) {
  return METRICS.filter(m => !m.opt || series(ctx, m.k).length).map(m => { const p = series(ctx, m.k); const last = p[p.length - 1], prev = p[p.length - 2]; const d = last && prev ? last.v - prev.v : null; const cls = d == null || Math.abs(d) < 1e-9 ? "muted" : (!m.good ? "muted" : d * m.good > 0 ? "good" : "bad");
    return `<button type="button" class="metric" data-metric="${m.k}" aria-pressed="${m.k === sel}"><span class="k">${m.n}</span><span class="v num">${last ? last.v.toFixed(m.dig) : "—"}<small class="muted" style="font-size:.7rem;font-weight:500"> ${m.u}</small></span><span class="d num ${cls}">${d == null ? "&nbsp;" : sg(d, m.dig)}</span></button>`; }).join("");
}
function drawChart(el, pts, opts) {
  const W = 340, H = 190, L = 36, R = 10, T = 12, B = 26;
  if (!pts.length) { el.innerHTML = `<div class="empty">אין עדיין נתונים למדד הזה. הוסף שקילה.</div>`; return; }
  const last = pts[pts.length - 1]; const tl = parseD(last.d) / 864e5; const t0 = parseD(pts[0].d) / 864e5; const tEnd = Math.max(tl + (opts.proj ? 56 : 7), t0 + 14);
  const proj = opts.proj ? [{ t: tl, v: last.v }, { t: tEnd, v: last.v - opts.proj * ((tEnd - tl) / 7) }] : [];
  const vs = pts.map(p => p.v).concat(proj.map(p => p.v)).concat(opts.goal ? [opts.goal] : []);
  const span = Math.max(...vs) - Math.min(...vs); const padv = Math.max(1, span * 0.1);
  const lo = Math.floor(Math.min(...vs) - padv), hi = Math.ceil(Math.max(...vs) + padv);
  const X = t => L + (W - L - R) * (t - t0) / (tEnd - t0), Y = v => T + (H - T - B) * (hi - v) / (hi - lo);
  let g = ""; const step = Math.max(1, Math.ceil((hi - lo) / 5));
  for (let v = lo; v <= hi; v += step) g += `<line x1="${L}" x2="${W - R}" y1="${Y(v)}" y2="${Y(v)}" stroke="#232731" stroke-width="1"/><text x="${L - 6}" y="${Y(v) + 3}" text-anchor="end">${v}</text>`;
  for (let t = t0; t <= tEnd; t += 14) { const d = new Date(t * 864e5); g += `<text x="${X(t)}" y="${H - 8}" text-anchor="middle">${d.getDate()}/${d.getMonth() + 1}</text>`; }
  if (opts.goal && opts.goal >= lo && opts.goal <= hi) g += `<line x1="${L}" x2="${W - R}" y1="${Y(opts.goal)}" y2="${Y(opts.goal)}" stroke="#35D68A" stroke-width="1" stroke-dasharray="2 3"/><text x="${W - R}" y="${Y(opts.goal) - 4}" text-anchor="end" style="fill:#35D68A">יעד</text>`;
  if (proj.length) g += `<line x1="${X(proj[0].t)}" y1="${Y(proj[0].v)}" x2="${X(proj[1].t)}" y2="${Y(proj[1].v)}" stroke="#FFA03A" stroke-opacity=".7" stroke-width="2" stroke-dasharray="5 4"/>`;
  if (pts.length > 1) { const line = pts.map((p, i) => `${i ? "L" : "M"}${X(parseD(p.d) / 864e5).toFixed(1)},${Y(p.v).toFixed(1)}`).join(" "); const area = line + ` L${X(tl).toFixed(1)},${H - B} L${X(t0).toFixed(1)},${H - B} Z`; g += `<defs><linearGradient id="ag${opts.id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FF6A2B" stop-opacity=".35"/><stop offset="1" stop-color="#FF6A2B" stop-opacity="0"/></linearGradient></defs><path d="${area}" fill="url(#ag${opts.id})"/><path d="${line}" fill="none" stroke="#FF6A2B" stroke-width="2.5" stroke-linejoin="round"/>`; }
  pts.forEach((p, i) => { const end = i === pts.length - 1; g += `<circle cx="${X(parseD(p.d) / 864e5)}" cy="${Y(p.v)}" r="${end ? 5 : 3}" fill="${end ? "#FF6A2B" : "#121419"}" stroke="#FF6A2B" stroke-width="2"/>`; });
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="גרף" direction="ltr">${g}</svg>`;
}

/* ---------- storage (Supabase) ---------- */
const LS = "fitvibe-app"; const queues = {};
let sb = null;
const errMsg = e => (e && (e.message || e.error_description || e.code)) || String(e || "");
function qwrite(key, fn) {
  const p = (queues[key] || Promise.resolve()).then(async () => { const r = await fn(); if (r && r.error) throw r.error; })
    .catch(e => { showStatus("השמירה נכשלה: " + errMsg(e) + ". בדוק חיבור לאינטרנט ונסה שוב."); });
  queues[key] = p; return p;
}
function saveProfile(partial) {
  const row = {}; ["settings", "fstats", "saved"].forEach(k => { if (k in partial) row[k] = partial[k]; });
  if (!Object.keys(row).length) return Promise.resolve();
  return qwrite("profile", () => sb.from("profiles").update(row).eq("id", S.uid));
}
function saveDay(date) {
  const d = S.days[date] || { meals: [], workouts: [] }; S.days[date] = d; render();
  return qwrite("day-" + date, () => sb.from("days").upsert({ user_id: S.uid, date, meals: d.meals || [], workouts: d.workouts || [], water: Number(d.water) || 0, updated: new Date().toISOString() }, { onConflict: "user_id,date" }));
}
function saveSettings() { render(); return saveProfile({ settings: { ...S.settings } }); }
function saveWeigh(date, obj) {
  if (!obj) delete S.weighins[date]; else S.weighins[date] = { date, ...obj }; render();
  return qwrite("wi-" + date, () => obj ? sb.from("weighins").upsert({ user_id: S.uid, date, data: obj, updated: new Date().toISOString() }, { onConflict: "user_id,date" }) : sb.from("weighins").delete().eq("user_id", S.uid).eq("date", date));
}
async function fetchAll(build) {
  let out = [], from = 0;
  for (;;) { const { data, error } = await build().range(from, from + 999); if (error) throw error; out = out.concat(data || []); if (!data || data.length < 1000) break; from += 1000; }
  return out;
}
function profileToState(p) {
  S.name = p.full_name || ""; S.username = p.username || ""; S.email = p.email || ""; S.phone = p.phone || "";
  S.isOwner = p.role === "coach"; S.status = S.isOwner ? "approved" : (p.status || "approved");
  S.settings = { ...DEFAULTS, ...(p.settings || {}) };
  S.fstats = { counts: { ...((p.fstats || {}).counts || {}) }, last: { ...((p.fstats || {}).last || {}) } };
  S.saved = Array.isArray(p.saved) ? p.saved : []; S.coachNote = p.coach_note || "";
  S.weekTask = p.week_task || ""; S.isAdmin = S.isOwner && !!p.is_admin;
}
async function loadMine() {
  const [p, days, wis] = await Promise.all([
    sb.from("profiles").select("*").eq("id", S.uid).maybeSingle(),
    fetchAll(() => sb.from("days").select("date,meals,workouts,water").eq("user_id", S.uid).gte("date", addDays(todayStr(), -730)).order("date")),
    fetchAll(() => sb.from("weighins").select("date,data").eq("user_id", S.uid).order("date")),
  ]);
  if (p.error) throw p.error;
  if (!p.data) throw new Error("profile missing");
  profileToState(p.data);
  S.days = {}; days.forEach(r => S.days[r.date] = { date: r.date, meals: r.meals || [], workouts: r.workouts || [], water: r.water || 0 });
  S.weighins = {}; wis.forEach(r => S.weighins[r.date] = { date: r.date, ...(r.data || {}) });
  await loadCoach();
}

/* photos: private storage, shown through short-lived signed links */
const urlCache = {};
async function uploadPhoto(blob) {
  const path = S.uid + "/" + uid() + ".jpg";
  const { error } = await sb.storage.from("photos").upload(path, blob, { contentType: "image/jpeg", upsert: false });
  if (error) throw error; return path;
}
let hydrateQ = false;
function hydratePhotos() {
  if (hydrateQ) return; hydrateQ = true;
  requestAnimationFrame(async () => {
    hydrateQ = false;
    const imgs = [...document.querySelectorAll("img[data-ph]")]; const now = Date.now();
    const need = [...new Set(imgs.map(i => i.dataset.ph).filter(p => !urlCache[p] || now - urlCache[p].t > 50 * 60e3))];
    if (need.length && sb) { try { const { data } = await sb.storage.from("photos").createSignedUrls(need, 3600); (data || []).forEach(x => { if (x.signedUrl) urlCache[x.path] = { u: x.signedUrl, t: now }; }); } catch (e) {} }
    document.querySelectorAll("img[data-ph]").forEach(i => { const c = urlCache[i.dataset.ph]; if (c && i.getAttribute("src") !== c.u) i.src = c.u; });
  });
}
const phImg = (path, cls, alt) => `<img class="${cls} photo-ph" data-ph="${esc(path)}" alt="${esc(alt || "")}" loading="lazy">`;
function showStatus(t) { const el = $("status"); el.textContent = t; el.hidden = !t; }
let toastT; function toast(t, ms) { const el = $("toast"); el.textContent = t; el.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => el.hidden = true, ms || 1900); }

/* ---------- the coach, close to the client ---------- */
const coachName = () => (S.coach && S.coach.name) || "המאמן";
const coachInfo = () => (S.coach && S.coach.info) || {};
const isMyOwnCoach = () => !!S.coach && S.coach.id === S.uid;
const safeUrl = u => /^https?:\/\/\S+$/i.test(String(u || "").trim()) ? String(u).trim() : "";
const firstOf = p => String((p && (p.first_name || p.full_name || p.username || p.email)) || "").trim().split(/\s+/)[0] || "";
function askBtn(cls, text) {
  if (!S.coach || isMyOwnCoach()) return "";
  const l = waLink(S.coach.phone, text || `היי ${coachName()}, יש לי שאלה: `); if (!l) return "";
  return `<a class="btn small wa ${cls || ""}" href="${esc(l)}" target="_blank" rel="noopener">💬 שאל את ${esc(coachName())}</a>`;
}
async function loadCoach() {
  try { const { data, error } = await sb.rpc("my_coach"); S.coach = error || !data ? null : data; } catch (_) { S.coach = null; }
  try {
    const { data, error } = await sb.from("feedback").select("id,coach_id,kind,ref,ref_date,emoji,body,created,seen").eq("client_id", S.uid).gte("created", new Date(Date.now() - 90 * 864e5).toISOString()).order("created");
    S.feedback = error ? [] : data || [];
  } catch (_) { S.feedback = []; }
}
function renderCoachCard() {
  const el = $("coach-card"), c = S.coach;
  if (!c) { el.hidden = true; $("coach-note").hidden = !S.coachNote; if (S.coachNote) $("coach-note").innerHTML = `<b>הודעה מהמאמן:</b> ${esc(S.coachNote)}`; renderNewFeedback(); return; }
  $("coach-note").hidden = true; el.hidden = false;
  const n = esc(coachName()), own = isMyOwnCoach(), info = coachInfo();
  const task = S.weekTask || info.task || "", group = safeUrl(info.group), session = info.session || "";
  el.innerHTML = `<div class="cc-head"><span class="cc-ava" aria-hidden="true">${esc(coachName().slice(0, 1))}</span><div class="cc-who"><b>${n}</b><span class="small">${own ? "ככה הלקוחות שלך רואים את הכרטיס" : "המאמן/ת שלך"}</span></div>${askBtn()}</div>`
    + (task ? `<div class="cc-task"><div class="cc-eyebrow">📌 המשימה של השבוע מ${n}</div><div>${esc(task)}</div></div>` : own ? `<div class="small muted">עוד אין משימה שבועית. מגדירים אותה בלשונית ניהול.</div>` : "")
    + (S.coachNote ? `<div class="cc-note"><b>הודעה מ${n}:</b> ${esc(S.coachNote)}</div>` : "")
    + (group || session ? `<div class="cc-comm">${session ? `<span>🗓️ המפגש הבא: <b>${esc(session)}</b></span>` : ""}${group ? `<a class="btn small ghost" href="${esc(group)}" target="_blank" rel="noopener">👥 לקבוצת הקהילה</a>` : ""}</div>` : "");
  renderNewFeedback();
}
function mealOf(f) { return (((S.days[f.ref_date] || {}).meals) || []).find(m => m.id === f.ref); }
function fbLine(f) {
  if (f.kind === "weigh") return `<b>💬 ${esc(coachName())} על השקילה שלך:</b> ${esc(f.body || f.emoji)}`;
  const m = mealOf(f);
  return `<b>${esc(coachName())} הגיב/ה לארוחה שלך ${esc(f.emoji || "💬")}</b>${f.body ? " " + esc(f.body) : ""}${m ? ` <span class="small muted">(${esc(m.name.split(" + ")[0].slice(0, 40))})</span>` : ""}`;
}
function renderNewFeedback() {
  const fresh = (S.feedback || []).filter(f => !f.seen);
  $("fb-new").innerHTML = fresh.length ? `<div class="note fbnew">${fresh.slice(-4).map(f => `<div>${fbLine(f)}</div>`).join("")}<div class="actions" style="margin-top:8px"><button class="btn small" type="button" id="fb-thanks">תודה 🙏</button>${askBtn("", `היי ${coachName()}, ראיתי את התגובה שלך 🙏 `)}</div></div>` : "";
}
$("fb-new").addEventListener("click", async e => {
  if (e.target.id !== "fb-thanks") return;
  (S.feedback || []).forEach(f => f.seen = true); renderNewFeedback();
  try { await sb.rpc("feedback_seen"); } catch (_) {}
});
function mealFb(m) {
  const fs = (S.feedback || []).filter(f => f.kind === "meal" && f.ref === m.id); if (!fs.length) return "";
  return fs.map(f => `<div class="fbm">${esc(f.emoji)} ${esc(coachName())}${f.body ? ": " + esc(f.body) : ""}</div>`).join("");
}
function weighFb(d) {
  const f = (S.feedback || []).filter(x => x.kind === "weigh" && x.ref === d).pop();
  if (f) return `<div class="fbm">💬 ${esc(coachName())}: ${esc(f.body || f.emoji)}</div>`;
  return S.coach && !isMyOwnCoach() && d >= addDays(todayStr(), -7) ? `<div class="small muted">המשוב מ${esc(coachName())} בדרך 💬</div>` : "";
}
document.addEventListener("visibilitychange", async () => {
  if (document.visibilityState !== "visible" || !S.uid || S.status !== "approved") return;
  const before = (S.feedback || []).length; await loadCoach(); if ((S.feedback || []).length !== before || S.tab === "today") renderToday();
});

/* ---------- render: today ---------- */
function render() { renderToday(); renderBody(); renderGoals(); if (S.uid) renderAccount(); }
function renderToday() {
  const c = dayCalc(S.date);
  $("d-pick").value = S.date;
  if (S.tab === "today") $("hdr-title").textContent = S.date === todayStr() ? "היום" : heDate(S.date);
  renderCoachCard();
  $("e-maint").textContent = fmt(c.maint); $("e-burn").textContent = "+" + fmt(c.ex); $("e-def").textContent = "−" + fmt(c.def); $("e-budget").textContent = fmt(c.budget);
  $("k-goal").textContent = fmt(c.budget); $("k-eaten").textContent = fmt(c.eaten); $("k-burn").textContent = "+" + fmt(c.ex);
  const over = c.left < 0;
  $("r-left").textContent = fmt(Math.abs(c.left)); $("r-left").className = "big num" + (over ? " bad" : "");
  $("r-left-top").textContent = over ? "חריגה של" : "נשארו";
  const frac = c.budget > 0 ? Math.min(1, c.eaten / c.budget) : 0;
  const prog = $("ring-prog"); prog.style.strokeDashoffset = String(326.7 * (1 - frac)); prog.setAttribute("stroke", over ? "#FF4D57" : "url(#rg)");
  const pt = Number(S.settings.proteinTarget) || 0;
  $("e-prot").textContent = r0(c.prot) + " גר׳"; $("e-prot").className = pt && c.prot >= pt ? "good" : ""; $("e-prot-t").textContent = pt ? "מתוך " + pt : "";
  $("prot-bar").style.width = (pt ? Math.min(100, c.prot / pt * 100) : 0) + "%";
  $("ring-prot").style.strokeDashoffset = String(257.6 * (1 - (pt ? Math.min(1, c.prot / pt) : 0)));
  allPresets = savedMeals(); $("presets").innerHTML = allPresets.length ? allPresets.map((p, i) => `<button class="chip" data-preset="${i}">★ ${esc(p.name.split(":")[0].slice(0, 28))}</button>`).join("") : `<span class="small muted">טיפ: לחץ ★ ליד ארוחה כדי לשמור אותה, ואז תוסיף אותה בלחיצה אחת.</span>`;
  $("meal-tot").textContent = c.meals.length ? `${c.meals.length} ארוחות · ${fmt(c.eaten)} קק״ל` : ""; renderPace(c);
  $("meal-list").innerHTML = c.meals.length ? c.meals.map(m => `<div class="row">${thumb(m)}<div class="main"><div class="name">${esc(m.name)}${m.guess ? ' <span class="tag guess">הערכה</span>' : ""}</div><div class="meta num">${r0(m.protein)} גר׳ חלבון</div>${mealFb(m)}</div><div class="val num">${fmt(m.kcal)}</div><button class="x" data-fav="${esc(m.id)}" aria-label="שמור כארוחה קבועה" style="color:${savedMeals().some(x => x.name === m.name) ? "var(--accent2)" : ""}">★</button><button class="x" data-del-meal="${esc(m.id)}" aria-label="מחק">×</button></div>`).join("") : `<div class="empty">עוד לא נרשמו ארוחות. חפש מזון למעלה או בחר ארוחה קבועה.</div>`;
  renderGallery(c.meals);
  const kg = weightOn(S.date);
  $("wk-tot").textContent = c.wks.length ? `+${fmt(c.ex)} קק״ל ליעד` : "";
  $("wk-list").innerHTML = c.wks.length ? c.wks.map(w => { const L = wkLabel(w); return `<div class="row"><div class="wk-ico">${L.i}</div><div class="main"><div class="name">${L.t}${w.guess ? ' <span class="tag guess">' + esc(w.guess) + '</span>' : ""}</div><div class="meta num">${esc(L.m)}</div></div><div class="val num good">+${fmt(burn(w, kg))}</div><button class="x" data-del-wk="${esc(w.id)}" aria-label="מחק אימון">×</button></div>`; }).join("") : `<div class="empty">אין אימון ביום הזה.</div>`;
  updateEst(); renderCoach();
}
function curWk() {
  const k = S.wkKind;
  if (k === "run") return { kind: "run", km: Number($("w-km").value) || 0, pace: $("w-pace").value.trim() };
  if (k === "strength") return { kind: "strength", minutes: Number($("w-smin").value) || 0, met: Number($("w-sint").value) || 3.5 };
  return { kind: "incline", minutes: Number($("w-imin").value) || 0, incline: Number($("w-inc").value) || 0, speed: Number($("w-spd").value) || 0 };
}
function updateEst() { const w = curWk(); let extra = ""; if (w.kind === "run") { const pm = paceMin(w.pace); if (pm && w.km) extra = ` · כ-${r0(pm * w.km)} דק׳`; } $("w-est").innerHTML = `שריפה משוערת: <b class="num">+${fmt(burn(w, weightOn(S.date)))}</b> קק״ל${extra}`; }

/* meal-first pace feedback: clients think in meals, the app does the calorie math */
function paceInfo(c, date) {
  const plan = Math.max(1, Math.min(10, Number(S.settings.mealsPerDay) || 5)); const n = c.meals.length;
  const isToday = date === todayStr(); const now = new Date(); const h = now.getHours() + now.getMinutes() / 60;
  const frac = isToday ? Math.min(1, Math.max(0, (h - 7) / 14)) : 1;   // the day's eating window: 7:00 to 21:00
  const expected = c.budget * frac; const left = c.left;
  const remMeals = Math.max(1, plan - n); const perMeal = Math.max(0, left / remMeals);
  const per = `<b class="num">${remMeals}</b> ${remMeals === 1 ? "ארוחה" : "ארוחות"} של כ-<b class="num">${fmt(perMeal)}</b> קלוריות`;
  let cls, title, msg;
  if (left < -100) { cls = "bad"; title = "עברת היום את היעד"; msg = `ב-${fmt(-left)} קלוריות. זה קורה, ויום אחד לא מוחק את ההתקדמות. ${isToday ? "להמשך היום: ירקות, מים, ואם בא לך הליכה קלה." : "חוזרים לשגרה."}`; }
  else if (!n) { cls = "info"; title = isToday && h < 11 ? "בוקר טוב! ☀️" : "עוד לא נרשמה ארוחה"; msg = `התוכנית להיום: <b class="num">${plan}</b> ארוחות של כ-<b class="num">${fmt(c.budget / plan)}</b> קלוריות כל אחת.`; }
  else if (left <= 50) { cls = "good"; title = "סגרת את היעד להיום 🎯"; msg = "כל הכבוד! אם עדיין רעב: ירקות, מים או חלבון רזה."; }
  else if (isToday && c.eaten > expected + Math.max(250, c.budget * 0.15)) { cls = "warn"; title = "קצת מהר מהקצב"; msg = `נשארו לך ${per}. כדאי ארוחות קלות עם חלבון וירקות.`; }
  else if (isToday && h >= 16 && c.eaten < expected - c.budget * 0.3) { cls = "info"; title = "אכלת מעט עד עכשיו"; msg = `נשארו לך ${per}. לא לדלג, ארוחה מסודרת עכשיו תמנע התקף רעב בערב.`; }
  else { cls = "good"; title = isToday ? "אתה בקצב 👌" : "יום בקצב טוב 👌"; msg = isToday ? `נשארו לך ${per}.` : `נשארו ${fmt(left)} קלוריות בסוף היום.`; }
  return { cls, title, msg, plan, n, frac, isToday };
}
function renderPace(c) {
  const p = paceInfo(c, S.date);
  const dots = Array.from({ length: Math.max(p.plan, p.n) }, (_, i) => `<i class="${i < p.n ? "on" : ""}"></i>`).join("");
  const fill = c.budget > 0 ? Math.min(100, c.eaten / c.budget * 100) : 0;
  $("pace").className = "pace " + p.cls;
  $("pace").innerHTML = `<div class="pace-top"><b>${p.title}</b><span class="mdots" aria-label="${p.n} מתוך ${p.plan} ארוחות">${dots}</span></div><div class="pace-msg">${p.msg}</div>
    <div class="pbar" aria-hidden="true"><i style="width:${fill}%"></i>${p.isToday && p.frac > 0 && p.frac < 1 ? `<em style="inset-inline-start:${p.frac * 100}%" title="איפה כדאי להיות עכשיו"></em>` : ""}</div>
    <div class="small pace-leg">${p.isToday && p.frac > 0 && p.frac < 1 ? "הקו הלבן = איפה כדאי להיות בשעה הזו" : ""}</div>${p.isToday && (p.cls === "warn" || p.cls === "bad") ? `<div style="margin-top:8px">${askBtn("", `היי ${coachName()}, אני קצת מחוץ לקצב היום. מה כדאי לי לאכול בהמשך?`)}</div>` : ""}`;
}

/* ---------- render: body / goals / chat ---------- */
let selMetric = "weight";
function renderBody() {
  const ctx = me(); $("metrics").innerHTML = metricCards(ctx, selMetric);
  const m = METRICS.find(x => x.k === selMetric); const pts = series(ctx, selMetric);
  const def = Number(S.settings.deficit) || 0; const planned = def * 7 / 7700; const goal = Number(S.settings.goalWeight) || null;
  $("chart-title").textContent = m.n; $("chart-sub").textContent = selMetric === "weight" ? "קו מקווקו = תחזית לפי הגירעון" : "";
  drawChart($("chart"), pts, selMetric === "weight" ? { proj: planned, goal, id: "me" } : { id: "me" });
  const wpts = series(ctx, "weight"); const cur = wpts.length ? wpts[wpts.length - 1].v : Number(S.settings.weight) || 0; const rate = weeklyRate(wpts);
  const logged = []; for (let i = 1; i <= 7; i++) { const c = dayCalc(addDays(todayStr(), -i)); if (c.meals.length) logged.push(c.actualDef); }
  const avg = logged.length ? logged.reduce((a, b) => a + b) / logged.length : null;
  const rows = [["לפי הגירעון שבחרת", `${fmt(def)} קק״ל ביום ≈ <b class="good">${planned.toFixed(2)} ק״ג בשבוע</b>`], ["קצב בפועל (לפי שקילות)", rate == null ? `<span class="muted">יופיע אחרי שתי שקילות</span>` : `<b class="${rate <= 0 ? "good" : "bad"}">${sg(rate, 2)} ק״ג בשבוע</b>`], ["בעוד 4 שבועות", `<b>${(cur - planned * 4).toFixed(1)}</b> ק״ג`], ["בעוד 12 שבועות", `<b>${(cur - planned * 12).toFixed(1)}</b> ק״ג`]];
  if (goal && goal < cur && planned > 0) { const wks = (cur - goal) / planned; const dd = new Date(); dd.setDate(dd.getDate() + Math.round(wks * 7)); rows.push([`הגעה ליעד ${goal} ק״ג`, `בעוד כ-${wks.toFixed(0)} שבועות · <b class="good">${dd.toLocaleDateString("he-IL", { day: "numeric", month: "long", year: "numeric" })}</b>`]); }
  rows.push(["גירעון בפועל (7 ימים אחרונים)", avg == null ? `<span class="muted">יופיע אחרי יום מלא של רישום</span>` : `<b class="${avg >= def * 0.85 ? "good" : "bad"}">${fmt(avg)} קק״ל ביום</b> <span class="muted">(${logged.length} ימים)</span>`]);
  $("proj").innerHTML = rows.map(r => `<div class="row"><div class="main"><div class="meta">${r[0]}</div><div class="num">${r[1]}</div></div></div>`).join("");
  const ds = Object.keys(S.weighins).sort().reverse();
  $("wi-list").innerHTML = ds.length ? ds.map((d, i) => { const w = S.weighins[d]; const prev = ds[i + 1] ? S.weighins[ds[i + 1]] : null; const df = prev ? w.weight - prev.weight : null; const extra = [w.fat != null ? `שומן ${w.fat}%` : "", w.muscle != null ? `שריר ${w.muscle}` : "", w.water != null ? `מים ${w.water}%` : "", w.visceral != null ? `ויסצרלי ${w.visceral}` : ""].filter(Boolean).join(" · "); return `<div class="row"><div class="main"><div class="name num">${Number(w.weight).toFixed(1)} ק״ג</div><div class="meta">${heDate(d)}${extra ? " · " + esc(extra) : ""}</div>${weighFb(d)}</div><div class="val num small ${df == null ? "muted" : df <= 0 ? "good" : "bad"}">${df == null ? "" : sg(df)}</div><button class="x" data-del-wi="${d}" aria-label="מחק שקילה">×</button></div>`; }).join("") : `<div class="empty">אין עדיין שקילות.</div>`;
  if (!$("wi-date").value) $("wi-date").value = todayStr();
  renderBodyExtras();
}
function renderGoals() {
  const s = S.settings; const f = (id, v) => { const el = $(id); if (document.activeElement !== el) el.value = v ?? ""; };
  f("st-sex", s.sex || "m"); f("st-weight", s.weight); f("st-height", s.height); f("st-age", s.age); f("st-goal", s.goalWeight); f("st-meals", s.mealsPerDay || 5); f("st-maint", s.maintenance); f("st-def", s.deficit); f("st-prot", s.proteinTarget);
  const def = Number(s.deficit) || 0;
  $("st-hint").textContent = `גירעון של ${fmt(def)} ביום ≈ ${(def * 7 / 7700).toFixed(2)} ק״ג בשבוע. יעד קלורי ביום בלי אימון: ${fmt((Number(s.maintenance) || 0) - def)} קק״ל.`;
}

/* ---------- tabs ---------- */
const TITLES = { body: "גוף ומשקל", goals: "יעדים", admin: "ניהול לקוחות" };
function setTab(t) {
  if (t === "admin" && !S.isOwner) t = "today";
  S.tab = t;
  ["today", "body", "goals", "admin"].forEach(k => $("v-" + k).hidden = k !== t);
  document.querySelectorAll("nav.tabs button").forEach(b => { if (b.dataset.tab === t) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current"); });
  $("datenav").style.visibility = t === "today" ? "visible" : "hidden";
  if (t === "today") renderToday(); else $("hdr-title").textContent = TITLES[t];
  if (t === "admin") loadAdmin();
  tryLS(() => localStorage.setItem(LS + "-tab", t));
  window.scrollTo(0, 0);
}
document.querySelectorAll("nav.tabs button").forEach(b => b.addEventListener("click", () => setTab(b.dataset.tab)));
document.addEventListener("click", e => { const b = e.target.closest("[data-goto]"); if (b) setTab(b.dataset.goto); });

/* ---------- events: today ---------- */
$("d-prev").onclick = () => { S.date = addDays(S.date, -1); renderToday(); };
$("d-next").onclick = () => { S.date = addDays(S.date, 1); renderToday(); };
$("d-pick").onchange = e => { if (e.target.value) { S.date = e.target.value; renderToday(); } };
function dayObj(date) { if (!S.days[date]) S.days[date] = { date, meals: [], workouts: [] }; const d = S.days[date]; d.meals = (d.meals || []).slice(); d.workouts = (d.workouts || []).slice(); return d; }
$("presets").addEventListener("click", e => { const b = e.target.closest("[data-preset]"); if (!b) return; const p = allPresets[+b.dataset.preset]; if (!p) return; dayObj(S.date).meals.push({ id: uid(), name: p.name, kcal: p.kcal, protein: p.protein, t: Date.now() }); saveDay(S.date); toast("נוסף: " + p.name.split(":")[0]); });
$("meal-form").addEventListener("submit", e => { e.preventDefault(); const name = $("m-name").value.trim(), kcal = Number($("m-kcal").value); if (!name || !isFinite(kcal)) return; dayObj(S.date).meals.push({ id: uid(), name, kcal, protein: Number($("m-prot").value) || 0, t: Date.now() }); saveDay(S.date); e.target.reset(); toast("הארוחה נשמרה"); });
$("meal-list").addEventListener("click", e => { const b = e.target.closest("[data-del-meal]"); if (!b) return; const d = dayObj(S.date); d.meals = d.meals.filter(m => m.id !== b.dataset.delMeal); saveDay(S.date); });
$("wk-list").addEventListener("click", e => { const b = e.target.closest("[data-del-wk]"); if (!b) return; const d = dayObj(S.date); d.workouts = d.workouts.filter(w => w.id !== b.dataset.delWk); saveDay(S.date); });
document.querySelectorAll(".seg button").forEach(b => b.addEventListener("click", () => { S.wkKind = b.dataset.k; document.querySelectorAll(".seg button").forEach(x => x.setAttribute("aria-pressed", x === b ? "true" : "false")); document.querySelectorAll("[data-for]").forEach(el => el.hidden = el.dataset.for !== S.wkKind); updateEst(); }));
$("wk-form").addEventListener("input", updateEst);
$("wk-form").addEventListener("submit", e => { e.preventDefault(); const w = curWk(); if (w.kind === "run" && !w.km) return toast("הכנס מרחק"); if (w.kind !== "run" && !w.minutes) return toast("הכנס משך"); dayObj(S.date).workouts.push({ id: uid(), ...w }); saveDay(S.date); $("wk-details").open = false; toast("האימון נוסף, היעד עודכן"); });

/* ---------- body / goals events ---------- */
$("metrics").addEventListener("click", e => { const b = e.target.closest("[data-metric]"); if (b) { selMetric = b.dataset.metric; renderBody(); } });
$("wi-kg").addEventListener("input", () => { const h = Number(S.settings.height), w = Number($("wi-kg").value); $("wi-bmi").value = h && w ? (w / ((h / 100) ** 2)).toFixed(1) : ""; });
$("wi-form").addEventListener("submit", async e => {
  e.preventDefault(); const d = $("wi-date").value, kg = Number($("wi-kg").value); if (!d || !kg) return;
  const FIELDS = [["fat", "wi-fat"], ["water", "wi-water"], ["muscle", "wi-muscle"], ["bmr", "wi-bmr"], ["visceral", "wi-visc"], ["waist", "wi-waist"], ["hips", "wi-hips"], ["chest", "wi-chest"], ["arm", "wi-arm"], ["thigh", "wi-thigh"]];
  const o = { weight: kg }; FIELDS.forEach(([k, id]) => { const v = $(id).value; if (v !== "") o[k] = Number(v); });
  const prevW = series(me(), "weight"); const prevMin = prevW.length ? Math.min(...prevW.map(p => p.v)) : kg;
  if (wiPhoto) { try { o.photo = await uploadPhoto(wiPhoto); } catch (_) { toast("התמונה לא נשמרה"); } }
  saveWeigh(d, o);
  if (d >= (Object.keys(S.weighins).sort().pop() || "")) { S.settings.weight = kg; saveSettings(); }
  ["wi-kg", "wi-bmi"].concat(FIELDS.map(f => f[1])).forEach(id => $(id).value = ""); wiPhoto = null; $("wi-photo-prev").hidden = true;
  toast(S.coach && !isMyOwnCoach() ? `השקילה נשמרה ✓ המשוב מ${coachName()} בדרך 💬` : "השקילה נשמרה", 4000);
  if (prevW.length) checkKgMilestone(prevMin, kg);
});
$("wi-list").addEventListener("click", e => { const b = e.target.closest("[data-del-wi]"); if (b) saveWeigh(b.dataset.delWi, null); });
$("set-form").addEventListener("submit", e => { e.preventDefault(); const n = id => { const v = $(id).value; return v === "" ? null : Number(v); }; Object.assign(S.settings, { sex: $("st-sex").value, weight: n("st-weight"), height: n("st-height"), age: n("st-age"), goalWeight: n("st-goal"), maintenance: n("st-maint") || 2150, deficit: n("st-def") ?? 0, proteinTarget: n("st-prot"), mealsPerDay: n("st-meals") || 5 }); saveSettings(); toast("נשמר"); });
$("st-calc").onclick = () => { const w = Number($("st-weight").value), h = Number($("st-height").value), a = Number($("st-age").value); if (!w || !h || !a) return toast("צריך משקל, גובה וגיל"); const bmr = 10 * w + 6.25 * h - 5 * a + ($("st-sex").value === "f" ? -161 : 5); $("st-maint").value = Math.round(bmr * 1.25 / 10) * 10; toast("חושב לפי Mifflin. לחץ שמור"); };

/* ---------- food picker, plate, photos ---------- */
const CATS = [["fav", "הכי שלך"], ["carb", "פחמימות"], ["meat", "בשר, עוף ודגים"], ["dairy", "ביצים וחלב"], ["veg", "ירקות וסלטים"], ["fruit", "פירות"], ["fat", "שומנים ורטבים"], ["snack", "שייקים ונשנושים"]];
const FOOD_ROWS = [
 ["rice","carb","אורז לבן מבושל",130,2.7,150],["brice","carb","אורז מלא מבושל",112,2.6,150],["pasta","carb","פסטה מבושלת",158,5.8,150],["couscous","carb","קוסקוס מבושל",112,3.8,150],["bulgur","carb","בורגול מבושל",83,3.1,150],["quinoa","carb","קינואה מבושלת",120,4.4,150],["ptitim","carb","פתיתים מבושלים",150,5,150],["potato","carb","תפוח אדמה אפוי",93,2.5,200],["sweetpot","carb","בטטה אפויה",90,2,200],["corn","carb","תירס",96,3.4,100],["lentils","carb","עדשים מבושלות",116,9,150],["chickpea","carb","גרגירי חומוס מבושלים",164,8.9,100],["oats","carb","שיבולת שועל",389,13.5,40],["dietpita","carb","פיתה דיאט",99,3.5,1,"יח׳"],["pita","carb","פיתה רגילה",270,9,1,"יח׳"],["bread","carb","פרוסת לחם מלא",75,3.5,2,"יח׳"],["wbread","carb","פרוסת לחם לבן",80,2.7,2,"יח׳"],["tortilla","carb","טורטייה",180,5,1,"יח׳"],["ricecake","carb","פריכית אורז",35,0.7,2,"יח׳"],
 ["chicken","meat","חזה עוף מבושל",165,31,200],["thigh","meat","פרגית צלויה",210,26,150],["turkey","meat","חזה הודו",135,30,150],["schnitzel","meat","שניצל עוף",250,20,150],["beef","meat","בשר טחון 10% מבושל",215,26,150],["steak","meat","סטייק אנטריקוט",290,24,200],["kebab","meat","קבב",250,17,150],["salmon","meat","סלמון אפוי",206,22,150],["tilapia","meat","אמנון/מושט",128,26,150],["tunaw","meat","טונה במים (מסוננת)",116,26,110],["tunao","meat","טונה בשמן (מסוננת)",198,29,110],["pastrami","meat","פסטרמה הודו",100,18,50],
 ["egg","dairy","ביצה שלמה",78,6.3,2,"יח׳"],["white","dairy","חלבון ביצה",17,3.6,2,"יח׳"],["cottage","dairy","קוטג׳ 5%",95,11,125],["white5","dairy","גבינה לבנה 5%",98,8.5,125],["proyog","dairy","יוגורט חלבון",60,10,200],["yog0","dairy","יוגורט 0%",45,4.5,150],["yellow","dairy","גבינה צהובה 28%",350,25,20],["bulgarian","dairy","גבינה בולגרית 5%",130,14,50],["milk","dairy","חלב 3%",60,3.3,200],["tofu","dairy","טופו",144,15,100],
 ["vsalad","veg","סלט ירקות קצוץ",20,0.8,200],["tomato","veg","עגבנייה",18,0.9,120],["cucumber","veg","מלפפון",15,0.7,120],["pepper","veg","פלפל",31,1,120],["carrot","veg","גזר",41,0.9,100],["lettuce","veg","חסה",15,1.4,60],["broccoli","veg","ברוקולי מאודה",35,2.4,150],["cauli","veg","כרובית",25,1.9,150],["greenbean","veg","שעועית ירוקה",31,1.8,150],["mushroom","veg","פטריות",22,3,100],["eggplant","veg","חציל קלוי",35,1,150],["cabbage","veg","סלט כרוב (בלי מיונז)",25,1.3,150],["onion","veg","בצל",40,1.1,50],
 ["banana","fruit","בננה",89,1.1,120],["apple","fruit","תפוח",52,0.3,180],["orange","fruit","תפוז",47,0.9,150],["grapes","fruit","ענבים",69,0.7,150],["watermelon","fruit","אבטיח",30,0.6,300],["straw","fruit","תותים",32,0.7,150],["pineapple","fruit","אננס",50,0.5,150],["date","fruit","תמר מג׳הול",66,0.4,2,"יח׳"],
 ["olive","fat","שמן זית",884,0,10],["tahini","fat","טחינה גולמית",595,17,15],["tahinip","fat","טחינה מוכנה",300,8,30],["avocado","fat","אבוקדו",160,2,50],["hummus","fat","ממרח חומוס",250,7,50],["pb","fat","חמאת בוטנים",588,25,16],["almond","fat","שקדים",579,21,20],["walnut","fat","אגוזי מלך",654,15,20],["mayo","fat","מיונז",680,1,15],["ketchup","fat","קטשופ",112,1.2,15],
 ["shake","snack","שייק חלבון (מנה)",185,21,1,"יח׳"],["scoop","snack","אבקת חלבון (סקופ)",120,24,1,"יח׳"],["bar","snack","חטיף חלבון",200,20,1,"יח׳"],["granola","snack","גרנולה",450,10,40],["dchoc","snack","שוקולד מריר",550,7,20],["popcorn","snack","פופקורן (בלי חמאה)",380,12,30]
];
const FOODS = FOOD_ROWS.map(r => ({ id: r[0], cat: r[1], name: r[2], kcal: r[3], protein: r[4], def: r[5], unit: r[6] || null }));
const FOOD = Object.fromEntries(FOODS.map(f => [f.id, f]));
let catTouched = false, curCat = null, plate = [], pendingPhoto = null;
const cnt = id => (S.fstats.counts || {})[id] || 0;
const favs = () => FOODS.filter(f => cnt(f.id) > 0).sort((a, b) => cnt(b.id) - cnt(a.id)).slice(0, 15);
function openPicker(open) { $("picker").hidden = !open; if (open) renderFoods(); }
function renderFoods() {
  if (!catTouched) curCat = favs().length ? "fav" : "carb";
  const q = $("f-search").value.trim();
  $("f-cats").innerHTML = CATS.map(([k, n]) => `<button type="button" role="tab" data-cat="${k}" aria-selected="${k === curCat && !q}">${n}</button>`).join("");
  if ($("picker").hidden) return;
  const list = q ? FOODS.filter(f => f.name.includes(q)) : curCat === "fav" ? favs() : FOODS.filter(f => f.cat === curCat).sort((a, b) => cnt(b.id) - cnt(a.id));
  const inPlate = new Set(plate.map(p => p.fid));
  $("f-list").innerHTML = list.length ? list.map(f => `<div class="food"><div class="main"><div class="name">${esc(f.name)}${cnt(f.id) ? ` <span class="cnt">· ${cnt(f.id)}×</span>` : ""}</div><div class="meta num">${f.kcal} קק״ל · ${f.protein} ג׳ חלבון ${f.unit ? "ליחידה" : "ל-100 גר׳"}</div></div><button type="button" class="plus${inPlate.has(f.id) ? " on" : ""}" data-add="${f.id}" aria-label="הוסף ${esc(f.name)}">${inPlate.has(f.id) ? "✓" : "+"}</button></div>`).join("")
    : `<div class="empty">${q ? "לא מצאתי ברשימה. אפשר להוסיף ידנית בהוספה הידנית למטה." : "כאן יופיעו המזונות שאתה אוכל הכי הרבה."}</div>`;
}
function itemCalc(p) { const a = Number(p.amt) || 0; if (p.fid) { const f = FOOD[p.fid]; const k = f.unit ? a : a / 100; return { kcal: f.kcal * k, protein: f.protein * k }; } if (p.k100 != null) return { kcal: p.k100 * a / 100, protein: p.p100 * a / 100 }; return { kcal: p.kcal || 0, protein: p.protein || 0 }; }
const plateTotals = () => plate.reduce((t, p) => { const c = itemCalc(p); t.kcal += c.kcal; t.protein += c.protein; return t; }, { kcal: 0, protein: 0 });
function updatePlateNums() {
  plate.forEach(p => { const el = document.getElementById("pc-" + p.key); if (el) { const c = itemCalc(p); el.textContent = `${fmt(c.kcal)} קק״ל · ${r0(c.protein)} ג׳ חלבון`; } });
  const t = plateTotals(); $("plate-tot").textContent = `${fmt(t.kcal)} קק״ל · ${r0(t.protein)} ג׳ חלבון`;
}
function renderPlate() {
  $("plate").hidden = !plate.length && !pendingPhoto; $("cam-solo").hidden = !$("plate").hidden;
  $("plate-items").innerHTML = plate.length ? plate.map(p => { const f = p.fid ? FOOD[p.fid] : null; const unit = f && f.unit ? f.unit : "גר׳"; return `<div class="pi"><div class="nm">${esc(p.name)}<small id="pc-${p.key}"></small></div><label class="amt"><input type="number" inputmode="decimal" min="0" step="${f && f.unit ? 0.5 : 10}" value="${p.amt}" data-amt="${p.key}" aria-label="כמות ${esc(p.name)}">${unit}</label><button type="button" class="x" data-rm="${p.key}" aria-label="הסר">×</button></div>`; }).join("") : `<div class="small muted">יש תמונה. חפש מזונות למעלה והוסף אותם לארוחה.</div>`;
  updatePlateNums();
}
function addToPlate(fid) {
  const f = FOOD[fid]; if (!f) return; const ex = plate.find(p => p.fid === fid);
  if (ex) { const el = document.querySelector(`[data-amt="${ex.key}"]`); if (el) { el.focus(); el.select(); } return; }
  plate.push({ key: uid().slice(0, 12), fid, name: f.name, amt: (S.fstats.last || {})[fid] || f.def }); renderPlate(); renderFoods();
}
$("f-search").addEventListener("focus", () => openPicker(true));
$("f-search").addEventListener("click", () => openPicker(true));
$("f-search").addEventListener("input", () => { openPicker(true); renderFoods(); });
$("picker-close").onclick = () => { $("f-search").value = ""; openPicker(false); };
$("f-cats").addEventListener("click", e => { const b = e.target.closest("[data-cat]"); if (!b) return; curCat = b.dataset.cat; catTouched = true; $("f-search").value = ""; renderFoods(); $("f-list").scrollTop = 0; });
$("f-list").addEventListener("click", e => { const b = e.target.closest("[data-add]"); if (b) addToPlate(b.dataset.add); });
$("plate-items").addEventListener("input", e => { const i = e.target.closest("[data-amt]"); if (!i) return; const p = plate.find(x => x.key === i.dataset.amt); if (p) { p.amt = Number(i.value) || 0; updatePlateNums(); } });
$("plate-items").addEventListener("click", e => { const b = e.target.closest("[data-rm]"); if (!b) return; plate = plate.filter(p => p.key !== b.dataset.rm); renderPlate(); renderFoods(); });
async function shrink(file) { try { const img = await createImageBitmap(file); const s = Math.min(1, 1280 / Math.max(img.width, img.height)); const c = document.createElement("canvas"); c.width = Math.round(img.width * s); c.height = Math.round(img.height * s); c.getContext("2d").drawImage(img, 0, 0, c.width, c.height); return await new Promise(r => c.toBlob(b => r(b || file), "image/jpeg", 0.82)); } catch (e) { return file; } }
function clearPhoto() { if (pendingPhoto && !pendingPhoto.keep) URL.revokeObjectURL(pendingPhoto.url); pendingPhoto = null; $("m-photo").value = ""; $("m-photo-prev").hidden = true; $("m-photo-x").hidden = true; renderPlate(); }
$("m-photo").addEventListener("change", async e => {
  const file = e.target.files && e.target.files[0]; if (!file) return;
  const blob = await shrink(file); if (pendingPhoto) URL.revokeObjectURL(pendingPhoto.url); pendingPhoto = { blob, url: URL.createObjectURL(blob) };
  $("m-photo-prev").src = pendingPhoto.url; $("m-photo-prev").hidden = false; $("m-photo-x").hidden = false;
  renderPlate(); openPicker(false); openSnap(pendingPhoto);
});
$("m-photo-x").onclick = clearPhoto;
/* save the plate as a meal; the photo uploads in the background so sharing can happen right away */
function commitMeal(photoBlob, photoUrl) {
  const date = S.date, t = plateTotals();
  const items = plate.map(p => { const c = itemCalc(p); const f = p.fid ? FOOD[p.fid] : null; return { ...(p.fid ? { f: p.fid } : {}), name: p.name, amt: Number(p.amt) || 0, unit: f && f.unit ? f.unit : "גר׳", kcal: r0(c.kcal), protein: Math.round(c.protein * 10) / 10 }; });
  const name = items.map(i => `${i.name} ${i.amt} ${i.unit}`).join(" + ") || "ארוחה בתמונה";
  const meal = { id: uid(), name: name.slice(0, 200), kcal: r0(t.kcal), protein: Math.round(t.protein * 10) / 10, items, t: Date.now() };
  if (plate.some(p => p.guess)) meal.guess = true;
  dayObj(date).meals.push(meal); saveDay(date);
  const fs = { counts: { ...(S.fstats.counts || {}) }, last: { ...(S.fstats.last || {}) } };
  plate.forEach(p => { if (p.fid) { fs.counts[p.fid] = (fs.counts[p.fid] || 0) + 1; fs.last[p.fid] = Number(p.amt) || FOOD[p.fid].def; } });
  S.fstats = fs; saveProfile({ fstats: fs });
  if (photoBlob) uploadPhoto(photoBlob).then(path => {
    urlCache[path] = { u: photoUrl, t: Date.now() };
    const m = ((S.days[date] || {}).meals || []).find(x => x.id === meal.id); if (m) { m.photo = path; saveDay(date); }
  }).catch(() => toast("התמונה לא נשמרה, הארוחה כן"));
  return meal;
}
$("m-save").onclick = () => {
  if (!plate.length && !pendingPhoto) return;
  const ph = pendingPhoto; if (ph) ph.keep = true;
  const meal = commitMeal(ph && ph.blob, ph && ph.url);
  plate = []; clearPhoto(); $("f-search").value = ""; openPicker(false); renderPlate(); toast("הארוחה נשמרה");
  if (ph) offerShare(ph.blob, meal);
};

/* ---------- snap: photo -> "what's on the plate?" -> log + send to the coach ---------- */
const FOOD_EMOJI = { rice: "🍚", brice: "🍚", pasta: "🍝", couscous: "🥣", bulgur: "🥣", quinoa: "🥣", ptitim: "🍝", potato: "🥔", sweetpot: "🍠", corn: "🌽", lentils: "🫘", chickpea: "🫘", oats: "🥣", dietpita: "🫓", pita: "🫓", bread: "🍞", wbread: "🍞", tortilla: "🌯", ricecake: "🍘",
  chicken: "🍗", thigh: "🍗", turkey: "🦃", schnitzel: "🍗", beef: "🥩", steak: "🥩", kebab: "🍢", salmon: "🐟", tilapia: "🐟", tunaw: "🐟", tunao: "🐟", pastrami: "🥓",
  egg: "🥚", white: "🥚", cottage: "🧀", white5: "🧀", proyog: "🥛", yog0: "🥛", yellow: "🧀", bulgarian: "🧀", milk: "🥛", tofu: "🧈",
  vsalad: "🥗", tomato: "🍅", cucumber: "🥒", pepper: "🫑", carrot: "🥕", lettuce: "🥬", broccoli: "🥦", cauli: "🥦", greenbean: "🫛", mushroom: "🍄", eggplant: "🍆", cabbage: "🥬", onion: "🧅",
  banana: "🍌", apple: "🍎", orange: "🍊", grapes: "🍇", watermelon: "🍉", straw: "🍓", pineapple: "🍍", date: "🌴",
  olive: "🫒", tahini: "🥣", tahinip: "🥣", avocado: "🥑", hummus: "🥙", pb: "🥜", almond: "🌰", walnut: "🌰", mayo: "🥄", ketchup: "🍅",
  shake: "🥤", scoop: "🥤", bar: "🍫", granola: "🥣", dchoc: "🍫", popcorn: "🍿" };
const SNAP_DEFAULTS = ["rice", "chicken", "vsalad", "tahinip", "egg", "dietpita", "cottage", "sweetpot", "salmon", "tunaw", "avocado", "shake", "beef", "pasta", "proyog"];
const femoji = id => FOOD_EMOJI[id] || "🍽️";
const shortName = n => n.replace(/\s*\((מנה|מסוננת|בלי[^)]*)\)/g, "").replace(/\s+(מבושל(ת|ים|ות)?|אפוי(ה)?|צלוי(ה)?|קלוי)$/, "");
let snapPh = null, snapQ = "";
function mealKind(items) {
  const h = new Date().getHours() + new Date().getMinutes() / 60; const shake = items.some(p => p.fid === "shake" || p.fid === "scoop");
  if (shake && h < 12) return "שייק בוקר"; if (shake && h >= 20) return "שייק לילה";
  return h < 10.5 ? "ארוחת בוקר" : h < 12 ? "ארוחת ביניים" : h < 15.5 ? "ארוחת צהריים" : h < 18 ? "ארוחת ביניים" : h < 21.5 ? "ארוחת ערב" : "ארוחת לילה";
}
function lastPlate() {
  const ds = Object.keys(S.days).sort().reverse().slice(0, 21);
  for (const d of ds) { const ms = ((S.days[d] || {}).meals || []).slice().reverse(); const m = ms.find(x => (x.items || []).some(i => i.f && FOOD[i.f])); if (m) return m.items.filter(i => i.f && FOOD[i.f]); }
  return null;
}
function openSnap(ph) {
  snapPh = ph; snapQ = ""; $("snap-q").value = "";
  $("snap-img").src = ph.url;
  const coach = S.coach && !isMyOwnCoach();
  $("snap-send").hidden = !coach; $("snap-send").textContent = coach ? `שמור ושלח ל${coachName()} 💬` : "";
  $("snap-save").textContent = coach ? "רק לשמור" : "שמור ארוחה ✓"; $("snap-save").classList.toggle("ghost", coach);
  const last = lastPlate(); $("snap-last").hidden = !last || plate.length;
  if (last) $("snap-last").innerHTML = `⚡ כמו בפעם הקודמת: <b>${esc(last.map(i => shortName(FOOD[i.f].name)).join(" + ").slice(0, 60))}</b>`;
  $("snap-ov").hidden = false; document.body.classList.add("noscroll");
  renderSnap(true); aiGuess(ph.blob);
}
function closeSnap() { $("snap-ov").hidden = true; document.body.classList.remove("noscroll"); renderPlate(); renderFoods(); }
function snapList() {
  const q = snapQ.trim();
  if (q) return FOODS.filter(f => f.name.includes(q)).slice(0, 18);
  const fav = favs().map(f => f.id); const ids = [...new Set([...plate.filter(p => p.fid).map(p => p.fid), ...fav, ...SNAP_DEFAULTS])].slice(0, 15);
  return ids.map(id => FOOD[id]).filter(Boolean);
}
function renderSnap(anim) {
  const on = new Set(plate.map(p => p.fid));
  $("snap-chips").innerHTML = snapList().map((f, i) => `<button type="button" class="sch${on.has(f.id) ? " on" : ""}${anim ? " pop" : ""}" data-sf="${f.id}" style="--i:${i}" aria-pressed="${on.has(f.id)}"><span class="em" aria-hidden="true">${femoji(f.id)}</span><span class="nm">${esc(shortName(f.name))}</span></button>`).join("") || `<div class="empty">לא מצאתי. נסה מילה אחרת.</div>`;
  $("snap-sel").innerHTML = plate.map(p => { const f = p.fid ? FOOD[p.fid] : null; const c = itemCalc(p); const unit = f && f.unit ? f.unit : "גר׳";
    return `<div class="ssel"><span class="em" aria-hidden="true">${p.fid ? femoji(p.fid) : "🍽️"}</span><span class="nm">${esc(shortName(p.name))}${p.guess ? ' <span class="tag guess">AI</span>' : ""}<small class="num">${fmt(c.kcal)} קק״ל · ${r0(c.protein)} ג׳ חלבון</small></span>
      <span class="stp"><button type="button" data-st="${p.key}|-1" aria-label="פחות">−</button><b class="num">${p.amt}</b><small>${unit}</small><button type="button" data-st="${p.key}|1" aria-label="יותר">+</button></span></div>`; }).join("");
  const t = plateTotals(); const after = dayCalc(S.date); const left = after.left - t.kcal;
  $("snap-tot").innerHTML = plate.length ? `<b class="num">≈ ${fmt(t.kcal)}</b> קק״ל · <b class="num">${r0(t.protein)}</b> ג׳ חלבון <span class="muted">· ${left >= 0 ? `יישארו ${fmt(left)} להיום` : `חריגה של ${fmt(-left)}`}</span>` : `<span class="muted">בחר/י מה יש בצלחת</span>`;
  $("snap-send").disabled = !plate.length; $("snap-save").disabled = !plate.length;
  $("snap-kind").textContent = mealKind(plate) + " · " + new Date().toLocaleTimeString("he-IL", { hour: "2-digit", minute: "2-digit" });
}
const stepOf = f => f.unit ? (f.def >= 1 ? 1 : 0.5) : f.def >= 100 ? 25 : 10;
$("snap-chips").addEventListener("click", e => {
  const b = e.target.closest("[data-sf]"); if (!b) return; const id = b.dataset.sf; const ex = plate.find(p => p.fid === id);
  if (ex) plate = plate.filter(p => p !== ex); else { const f = FOOD[id]; plate.push({ key: uid().slice(0, 12), fid: id, name: f.name, amt: (S.fstats.last || {})[id] || f.def }); if (navigator.vibrate) try { navigator.vibrate(8); } catch (_) {} }
  if (snapQ) { snapQ = ""; $("snap-q").value = ""; }
  $("snap-last").hidden = true; renderSnap(false);
});
$("snap-sel").addEventListener("click", e => {
  const b = e.target.closest("[data-st]"); if (!b) return; const [k, d] = b.dataset.st.split("|"); const p = plate.find(x => x.key === k); if (!p) return;
  const f = p.fid ? FOOD[p.fid] : null; const st = f ? stepOf(f) : 10; const v = Math.round(((Number(p.amt) || 0) + st * Number(d)) * 10) / 10;
  if (v <= 0) plate = plate.filter(x => x !== p); else p.amt = v; renderSnap(false);
});
$("snap-q").addEventListener("input", e => { snapQ = e.target.value; renderSnap(false); });
$("snap-last").onclick = () => { const last = lastPlate(); if (!last) return; last.forEach(i => { if (!plate.some(p => p.fid === i.f)) plate.push({ key: uid().slice(0, 12), fid: i.f, name: FOOD[i.f].name, amt: i.amt || FOOD[i.f].def }); }); $("snap-last").hidden = true; renderSnap(true); };
$("snap-x").onclick = closeSnap;
$("snap-ov").addEventListener("click", e => { if (e.target.id === "snap-ov") closeSnap(); });
function composeMealText(meal) {
  const lines = (meal.items || []).map(i => `• ${shortName(i.name)} ${i.amt} ${i.unit}`);
  const c = dayCalc(S.date); const p = paceInfo(c, S.date);
  const mark = p.cls === "good" ? "✅" : p.cls === "warn" ? "⚠️" : p.cls === "bad" ? "❗" : "📊";
  return `🍽️ ${mealKind((meal.items || []).map(i => ({ fid: i.f })))} · ${new Date(meal.t).toLocaleTimeString("he-IL", { hour: "2-digit", minute: "2-digit" })}\n${lines.join("\n")}\n≈ ${fmt(meal.kcal)} קק״ל · ${r0(meal.protein)} ג׳ חלבון\n${mark} ${p.title.replace(/\s*[👌🎯☀️]+$/u, "")} · ${c.left >= 0 ? `נשארו להיום ${fmt(c.left)} קק״ל` : `מעל היעד ב-${fmt(-c.left)}`}\n📲 FIT&VIBE`;
}
function finishSnap(send) {
  if (!plate.length || !snapPh) return;
  const ph = snapPh; ph.keep = true;
  const meal = commitMeal(ph.blob, ph.url); const text = composeMealText(meal);
  plate = []; snapPh = null; clearPhoto(); closeSnap();
  if (!send) { toast("הארוחה נשמרה ✓"); return; }
  try { navigator.clipboard && navigator.clipboard.writeText(text).catch(() => {}); } catch (_) {}
  const file = new File([ph.blob], "meal.jpg", { type: "image/jpeg" });
  if (navigator.canShare && navigator.canShare({ files: [file], text })) {
    navigator.share({ files: [file], text }).then(() => toast(`נשלח ל${coachName()} 💬`, 2500)).catch(err => { if (!err || err.name !== "AbortError") openCoachChat(text); });
    toast(`בחר/י את הצ׳אט עם ${coachName()} 👇 (הטקסט גם הועתק)`, 4000);
  } else openCoachChat(text);
}
function openCoachChat(text) {
  const l = S.coach && waLink(S.coach.phone, text);
  if (!l) return toast(`הארוחה נשמרה. ל${coachName()} עוד אין מספר וואטסאפ באפליקציה`, 3500);
  window.open(l, "_blank", "noopener"); toast("הטקסט מוכן בצ׳אט. אפשר לצרף גם את התמונה 📎", 4000);
}
$("snap-send").onclick = () => finishSnap(true);
$("snap-save").onclick = () => finishSnap(false);
/* AI hook: when config.js gets aiEndpoint, the photo is sent there and the answer pre-selects foods.
   Expected answer: { items: [{ fid: "rice", amt: 150 }, ...] } using the ids from FOOD_ROWS. */
async function aiGuess(blob) {
  if (!CFG.aiEndpoint || plate.length) return;
  const box = $("snap-ai"); box.hidden = false; box.textContent = "🔍 מזהה מה בצלחת…";
  try {
    const fd = new FormData(); fd.append("image", blob, "meal.jpg");
    const { data } = await sb.auth.getSession();
    const r = await fetch(CFG.aiEndpoint, { method: "POST", body: fd, headers: data.session ? { Authorization: "Bearer " + data.session.access_token } : {} });
    const j = await r.json(); let n = 0;
    (j.items || []).forEach(i => { if (FOOD[i.fid] && !plate.some(p => p.fid === i.fid)) { plate.push({ key: uid().slice(0, 12), fid: i.fid, name: FOOD[i.fid].name, amt: Number(i.amt) || FOOD[i.fid].def, guess: true }); n++; } });
    box.textContent = n ? "✨ זיהיתי. תקן/י אם צריך" : "לא הצלחתי לזהות, בחר/י ידנית"; if (!$("snap-ov").hidden) renderSnap(true);
  } catch (_) { box.textContent = "לא הצלחתי לזהות, בחר/י ידנית"; }
  setTimeout(() => { box.hidden = true; }, 3500);
}
/* send the meal photo to the coach's WhatsApp, so the coach answers there (free: the phone's share sheet) */
let shareItem = null;
function offerShare(blob, meal) {
  if (!S.coach || isMyOwnCoach()) return;
  const text = `🍽️ ${meal.name.slice(0, 120)}\n${fmt(meal.kcal)} קק״ל · ${r0(meal.protein)} ג׳ חלבון`;
  shareItem = { file: new File([blob], "meal.jpg", { type: "image/jpeg" }), text };
  const n = esc(coachName());
  $("m-share").innerHTML = `<b>📤 לשלוח את הארוחה ל${n}?</b> ${n} יוכל/תוכל לענות לך ישר בוואטסאפ.<div class="actions" style="margin-top:8px"><button class="btn small wa" type="button" id="m-share-go">שלח ל${n} בוואטסאפ</button><button class="linkbtn" type="button" id="m-share-x">לא עכשיו</button></div>`;
  $("m-share").hidden = false;
}
$("m-share").addEventListener("click", async e => {
  if (e.target.id === "m-share-x") { $("m-share").hidden = true; shareItem = null; return; }
  if (e.target.id !== "m-share-go" || !shareItem) return;
  const it = shareItem;
  if (navigator.canShare && navigator.canShare({ files: [it.file] })) {
    try { await navigator.share({ files: [it.file], text: it.text }); $("m-share").hidden = true; shareItem = null; toast(`בחר את הצ׳אט עם ${coachName()} ושלח 👍`); return; }
    catch (err) { if (err && err.name === "AbortError") return; }
  }
  // No image sharing on this phone: open the chat with the text; the photo is attached by hand.
  const l = waLink(S.coach.phone, `היי ${coachName()}, הנה הארוחה שלי:\n${it.text}`);
  if (!l) return toast(`ל${coachName()} עוד אין מספר וואטסאפ באפליקציה`);
  window.open(l, "_blank", "noopener"); $("m-share").hidden = true; shareItem = null;
});
function thumb(m) { return m.photo ? phImg(m.photo, "thumb", "") : ""; }
function renderGallery(meals) {
  const ph = meals.filter(m => m.photo); $("gal-sec").hidden = !ph.length; $("gal-count").textContent = ph.length ? ph.length + " תמונות" : "";
  $("gallery").innerHTML = ph.map(m => `<figure>${phImg(m.photo, "", m.name)}<figcaption><b>${esc(m.name)}</b><span class="muted num">${fmt(m.kcal)} קק״ל${m.t ? " · " + new Date(m.t).toLocaleTimeString("he-IL", { hour: "2-digit", minute: "2-digit" }) : ""}</span></figcaption></figure>`).join("");
  hydratePhotos();
}


/* ---------- admin (coach) ---------- */
const INVITE = "היי! 💪 מצטרפים ל-FIT&VIBE, האפליקציה שלנו למעקב אוכל, אימונים ושקילות.\n1. פתחו את הקישור (בספארי באייפון / כרום באנדרואיד)\n2. לחצו \"הרשמה\" ומלאו את הפרטים\n3. לחצו \"הוסף למסך הבית\" כדי שהאפליקציה תהיה אצלכם כמו כל אפליקציה\n\n";
let clients = [], admCur = null, pending = [], coachesList = [], fbAll = [], myProf = null, admFilter = "";
const coachLabel = id => (coachesList.find(c => c.id === id) || {}).name || "";
const multiCoach = () => coachesList.length > 1;
/* sign-up requests waiting for approval */
function renderPending() {
  $("adm-pend-sec").hidden = !pending.length; $("adm-pend-n").textContent = pending.length;
  const opts = sel => coachesList.map(c => `<option value="${esc(c.id)}"${c.id === sel ? " selected" : ""}>${esc(c.name)}</option>`).join("");
  $("adm-pend").innerHTML = pending.map(p => `<div class="pend"><span class="who"><b>${esc(p.full_name || p.email)}</b><span dir="ltr">${esc(p.email || "")}${p.phone ? " · " + esc(p.phone) : ""}</span><span> · נרשם ${new Date(p.joined).toLocaleString("he-IL", { day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit" })}</span>${multiCoach() ? (S.isAdmin ? `<label class="small pcoach">מאמן/ת: <select data-pcoach="${esc(p.id)}">${opts(p.coach_id)}</select></label>` : "") : ""}</span><span class="acts"><button class="btn small ok" type="button" data-approve="${esc(p.id)}">אשר</button><button class="btn small no" type="button" data-reject="${esc(p.id)}">דחה</button></span></div>`).join("");
  setBadge(pending.length);
}
function setBadge(n) { $("adm-badge").hidden = !n; $("adm-badge").textContent = n; }
let rejArm = null;
$("adm-pend").addEventListener("click", async e => {
  const ok = e.target.closest("[data-approve]"), no = e.target.closest("[data-reject]"); if (!ok && !no) return;
  const id = (ok || no).dataset.approve || (ok || no).dataset.reject;
  if (no && rejArm !== id) { rejArm = id; no.textContent = "בטוח?"; setTimeout(() => { if (rejArm === id) { rejArm = null; no.textContent = "דחה"; } }, 3000); return; }
  const row = { status: ok ? "approved" : "rejected" }; (ok || no).disabled = true;
  const sel = document.querySelector(`[data-pcoach="${id}"]`); if (ok && sel && S.isAdmin) row.coach_id = sel.value;
  const { error } = await sb.from("profiles").update(row).eq("id", id);
  if (error) { (ok || no).disabled = false; return toast("לא הצלחתי לעדכן: " + errMsg(error)); }
  const p = pending.find(x => x.id === id);
  toast(ok ? "אושר! עכשיו אפשר להיכנס" : "הבקשה נדחתה");
  if (ok && p && p.phone) { const l = waLink(p.phone, `היי ${firstOf(p)}, אישרתי אותך ב-FIT&VIBE 💪 אפשר להיכנס: ${appUrl()}`); if (l) toastLink(l); }
  loadAdmin();
});
function toastLink(href) { const el = $("toast"); el.innerHTML = `אושר ✓ <a href="${esc(href)}" target="_blank" rel="noopener" style="color:#04210f;background:#25D366;padding:3px 8px;border-radius:8px;margin-inline-start:6px;text-decoration:none;font-weight:700">שלח לו בוואטסאפ</a>`; el.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => el.hidden = true, 6000); }
async function checkPending(first) {
  if (!S.isOwner || !sb) return;
  const { data, error } = await sb.from("profiles").select("id,full_name,email,joined").eq("status", "pending").neq("role", "coach");
  if (error || !data) return;
  setBadge(data.length);
  const seen = tryLS(() => JSON.parse(localStorage.getItem(LS + "-seenpend") || "[]")) || [];
  const fresh = data.filter(p => !seen.includes(p.id));
  if (!fresh.length) return;
  tryLS(() => localStorage.setItem(LS + "-seenpend", JSON.stringify(seen.concat(fresh.map(p => p.id)).slice(-200))));
  const names = fresh.map(p => p.full_name || p.email).join(", ");
  $("pend-ov-text").textContent = fresh.length === 1 ? `${names} נרשם/ה ומחכה לאישור שלך.` : `${fresh.length} אנשים חדשים מחכים לאישור: ${names}`;
  $("pend-ov").hidden = false;
  if (document.visibilityState !== "visible" && "Notification" in window && Notification.permission === "granted") {
    try { const reg = await navigator.serviceWorker.getRegistration(); if (reg) reg.showNotification("FIT&VIBE: בקשת הרשמה חדשה", { body: $("pend-ov-text").textContent, icon: "icons/icon-192.png", tag: "pending" }); } catch (_) {}
  }
}
$("pend-ov-go").onclick = () => { $("pend-ov").hidden = true; setTab("admin"); };
$("pend-ov-x").onclick = () => { $("pend-ov").hidden = true; };
async function renderNotifState() {
  const has = "Notification" in window; const perm = has ? Notification.permission : "unsupported";
  let topic = ""; if (S.isAdmin) { try { const { data } = await sb.from("app_config").select("value").eq("key", "ntfy_topic").maybeSingle(); topic = data ? data.value : ""; } catch (_) {} }
  const ntfy = topic ? `<br>📱 <b>לקבל התראה לטלפון גם כשהאפליקציה סגורה:</b> התקן את האפליקציה החינמית <b>ntfy</b> (App Store / Google Play), לחץ <b>+</b> ורשום את הנושא: <code dir="ltr" style="user-select:all">${esc(topic)}</code>` : "";
  $("notif-state").innerHTML = (perm === "granted" ? "מופעלות במכשיר הזה כשהאפליקציה פתוחה ✓" : "כשנכנסת בקשה חדשה תראה חלון קופץ ומספר אדום על לשונית ניהול.") + ntfy
    + `<br>🔔 כדי לקבל התראה כשלקוח שוקל או צריך משוב: הפעל "תזכורות חכמות" בלשונית יעדים.`;
  $("notif-on").hidden = !has || perm !== "default";
}
$("notif-on").onclick = async () => { try { await Notification.requestPermission(); } catch (_) {} renderNotifState(); };
async function loadAdmin() {
  if (!S.isOwner) return;
  $("adm-list").innerHTML = `<div class="empty">טוען לקוחות…</div>`;
  try {
    const since = addDays(todayStr(), -30);
    const [ps, ds, ws, fb] = await Promise.all([
      fetchAll(() => sb.from("profiles").select("*").order("joined")),
      fetchAll(() => sb.from("days").select("user_id,date,meals,workouts,water").gte("date", since).order("date")),
      fetchAll(() => sb.from("weighins").select("user_id,date,data").order("date")),
      sb.from("feedback").select("*").gte("created", addDays(todayStr(), -60)).order("created").then(r => r.error ? [] : r.data || [], () => []),
    ]);
    fbAll = fb;
    const byU = {}; ps.forEach(p => byU[p.id] = { settings: { ...DEFAULTS, ...(p.settings || {}) }, days: {}, weighins: {} });
    ds.forEach(r => { if (byU[r.user_id]) byU[r.user_id].days[r.date] = { date: r.date, meals: r.meals || [], workouts: r.workouts || [], water: r.water || 0 }; });
    ws.forEach(r => { if (byU[r.user_id]) byU[r.user_id].weighins[r.date] = { date: r.date, ...(r.data || {}) }; });
    myProf = ps.find(p => p.id === S.uid) || null; S.isAdmin = !!(myProf && myProf.is_admin);
    coachesList = ps.filter(p => p.role === "coach").map(p => ({ id: p.id, name: firstOf(p) || "מאמן", admin: !!p.is_admin }));
    pending = ps.filter(p => p.status === "pending" && p.role !== "coach"); renderPending();
    clients = ps.filter(p => p.role === "coach" || (p.status || "approved") === "approved").map(p => ({ id: p.id, name: p.full_name || p.username || p.email || "לקוח", first: firstOf(p), username: p.username, email: p.email, phone: p.phone, joined: p.joined, self: p.id === S.uid, isCoach: p.role === "coach", coachId: p.coach_id, profile: p, ctx: byU[p.id] }));
    // admin: choose whose clients to see
    $("adm-coach-l").hidden = !(S.isAdmin && multiCoach());
    if (!$("adm-coach-l").hidden) $("adm-coach").innerHTML = `<option value="">כל המאמנים</option>` + coachesList.map(c => `<option value="${esc(c.id)}"${c.id === admFilter ? " selected" : ""}>${esc(c.name)}${c.id === S.uid ? " (אני)" : ""}</option>`).join("");
    fillMeForm();
    renderAdmin(); renderNotifState();
    if (admCur) { const c = clients.find(x => x.id === admCur.id); if (c && !$("adm-detail").hidden) openClient(c.id, true); }
  } catch (e) { $("adm-list").innerHTML = `<div class="empty">לא הצלחתי לטעון לקוחות (${esc(errMsg(e))}).</div>`; }
}
$("adm-coach").addEventListener("change", () => { admFilter = $("adm-coach").value; renderAdmin(); });
function fillMeForm() {
  const info = (myProf && myProf.coach_info) || {};
  const f = (id, v) => { if (document.activeElement !== $(id)) $(id).value = v || ""; };
  f("me-task", info.task); f("me-group", info.group); f("me-session", info.session); f("me-phone", myProf && myProf.phone);
  $("adm-me").open = !$("adm-me").dataset.touched && !info.task && !info.group;
}
$("adm-me").addEventListener("toggle", () => $("adm-me").dataset.touched = "1");
$("adm-me-form").addEventListener("submit", async e => {
  e.preventDefault(); if (!myProf) return;
  const group = $("me-group").value.trim(); if (group && !safeUrl(group)) return toast("הקישור לקבוצה צריך להתחיל ב-https://");
  const info = { ...(myProf.coach_info || {}), task: $("me-task").value.trim(), group, session: $("me-session").value.trim() };
  const phone = $("me-phone").value.trim() || null;
  const { error } = await sb.from("profiles").update({ coach_info: info, phone }).eq("id", S.uid);
  if (error) return toast("השמירה נכשלה: " + errMsg(error));
  myProf.coach_info = info; myProf.phone = phone;
  if (S.coach && S.coach.id === S.uid) { S.coach.info = info; S.coach.phone = phone; }
  toast("נשמר. הלקוחות שלך יראו את זה בדף הבית"); render();
});
function lastContact(c) {
  const ts = [c.profile.coach_contact, c.joined].concat(fbAll.filter(f => f.client_id === c.id).map(f => f.created)).filter(Boolean).map(t => new Date(t).getTime());
  return ts.length ? Math.max(...ts) : 0;
}
const daysSince = t => Math.floor((Date.now() - t) / 864e5);
async function recordContact(id) {
  const now = new Date().toISOString(); const c = clients.find(x => x.id === id); if (c) c.profile.coach_contact = now;
  try { await sb.from("profiles").update({ coach_contact: now }).eq("id", id); } catch (_) {}
}
document.addEventListener("click", e => { const a = e.target.closest("[data-contact]"); if (a) { recordContact(a.dataset.contact); setTimeout(() => { if (!$("adm-detail").hidden && admCur) renderContact(admCur); else renderRelations(); }, 50); } });
function milestones(c) {
  const out = [], n = c.first || "היי";
  const w = series(c.ctx, "weight"); const lost = w.length >= 2 ? w[0].v - w[w.length - 1].v : 0;
  const kg = [15, 10, 5, 3].find(k => lost >= k);
  if (kg) out.push({ key: "kg" + kg, txt: `ירד/ה ${kg} ק״ג 🎉`, wa: `${n}, ראיתי שירדת כבר ${kg} ק״ג! 🎉 אני ממש גאה בך. אם יש לך חבר או חברה שהיו רוצים תוצאות כאלה, אשמח שתחבר בינינו 🙏` });
  const st = streakInfo(c.ctx).cur;
  if (st >= 30) out.push({ key: "st30", txt: `${st} ימי רישום ברצף 🔥`, wa: `${n}, כבר ${st} ימים ברצף שאתה רושם הכל 🔥 זו בדיוק העקביות שמביאה תוצאות. איך אתה מרגיש?` });
  const age = c.joined ? daysSince(new Date(c.joined).getTime()) : 0;
  const d = [90, 30].find(k => age >= k && age < k + 14);
  if (d) out.push({ key: "d" + d, txt: d === 30 ? "חודש ראשון באפליקציה" : "3 חודשים באפליקציה", wa: `${n}, עברו כבר ${d === 30 ? "חודש" : "3 חודשים"} מאז שהתחלנו! 💪 בוא נקבע שיחה קצרה: מה הלך טוב ומה היעד הבא?` });
  const ack = (((myProf && myProf.coach_info) || {}).acks || {})[c.id] || [];
  return out.filter(m => !ack.includes(m.key));
}
async function ackMilestone(cid, key) {
  if (!myProf) return; const info = { ...(myProf.coach_info || {}) }; const acks = { ...(info.acks || {}) };
  acks[cid] = [...new Set([...(acks[cid] || []), key])]; info.acks = acks; myProf.coach_info = info; renderRelations();
  const { error } = await sb.from("profiles").update({ coach_info: info }).eq("id", S.uid); if (error) toast("לא נשמר: " + errMsg(error));
}
function weighsAwaiting(c) {
  return Object.keys(c.ctx.weighins).filter(d => d >= addDays(todayStr(), -7)).filter(d => !fbAll.some(f => f.client_id === c.id && f.kind === "weigh" && f.ref === d)).sort();
}
function relScope() { const who = admFilter || S.uid; return clients.filter(c => !c.self && !c.isCoach && c.coachId === who); }
function renderRelations() {
  const sc = relScope(); const wa = (c, text) => { const l = waLink(c.phone, text); return l ? `<a class="btn small wa" href="${esc(l)}" target="_blank" rel="noopener" data-contact="${esc(c.id)}">וואטסאפ</a>` : ""; };
  const groups = [];
  const wi = sc.map(c => ({ c, ds: weighsAwaiting(c) })).filter(x => x.ds.length);
  if (wi.length) groups.push(`<div class="rel-h">⚖️ שקלו ומחכים למשוב שלך</div>` + wi.map(({ c, ds }) => { const d = ds[ds.length - 1], w = c.ctx.weighins[d]; return `<div class="rel"><button type="button" class="rel-main" data-client="${esc(c.id)}"><b>${esc(c.name)}</b><span class="small muted">${heDate(d)} · ${Number(w.weight).toFixed(1)} ק״ג</span></button><button class="btn small" type="button" data-client="${esc(c.id)}">כתוב משוב</button></div>`; }).join(""));
  const quiet = sc.map(c => ({ c, d: daysSince(lastContact(c)) })).filter(x => x.d >= 7).sort((a, b) => b.d - a.d);
  if (quiet.length) groups.push(`<div class="rel-h">📞 לא דיברתם 7 ימים ומעלה</div>` + quiet.map(({ c, d }) => `<div class="rel"><button type="button" class="rel-main" data-client="${esc(c.id)}"><b>${esc(c.name)}</b><span class="small muted">${d} ימים בלי קשר</span></button>${wa(c, `היי ${c.first || ""}, מה שלומך? 😊 רציתי לשמוע איך הולך השבוע`)}</div>`).join(""));
  const ms = []; sc.forEach(c => milestones(c).forEach(m => ms.push({ c, m })));
  if (ms.length) groups.push(`<div class="rel-h">🏆 הישגים: זמן לשיחה אישית או לבקש המלצה</div>` + ms.map(({ c, m }) => `<div class="rel"><button type="button" class="rel-main" data-client="${esc(c.id)}"><b>${esc(c.name)}</b><span class="small good">${esc(m.txt)}</span></button>${wa(c, m.wa)}<button class="btn small ghost" type="button" data-ack="${esc(c.id)}|${m.key}">טיפלתי ✓</button></div>`).join(""));
  $("adm-rel-sec").hidden = !groups.length && !sc.length;
  $("adm-rel").innerHTML = groups.length ? groups.join("") : `<div class="empty">אין כרגע משהו דחוף. כל הלקוחות שלך שמעו ממך השבוע 👌</div>`;
}
$("adm-rel").addEventListener("click", e => {
  const a = e.target.closest("[data-ack]"); if (a) { const [cid, key] = a.dataset.ack.split("|"); ackMilestone(cid, key); return; }
  const b = e.target.closest("[data-client]"); if (b) openClient(b.dataset.client);
});
function clientStats(c) {
  const w = series(c.ctx, "weight"); const cur = w.length ? w[w.length - 1].v : null, start = w.length ? w[0].v : null;
  const rate = weeklyRate(w); let logged = 0, onTarget = 0;
  for (let i = 0; i < 7; i++) { const k = dayCalcC(c.ctx, addDays(todayStr(), -i)); if (k.meals.length) { logged++; if (k.eaten <= k.budget + 100) onTarget++; } }
  const last = Object.keys(c.ctx.days).filter(d => (c.ctx.days[d].meals || []).length).sort().pop() || null;
  return { cur, chg: cur != null && start != null ? cur - start : null, rate, logged, onTarget, last };
}
function visibleClients() { return clients.filter(c => !admFilter || c.coachId === admFilter || c.id === admFilter); }
function renderAdmin() {
  const q = ($("adm-q").value || "").trim().toLowerCase();
  const vis = visibleClients();
  const st = vis.map(c => ({ c, s: clientStats(c) }));
  const real = st.filter(x => !x.c.self && !x.c.isCoach);
  const active = real.filter(x => x.s.logged > 0).length; const lost = real.reduce((a, x) => a + (x.s.chg && x.s.chg < 0 ? -x.s.chg : 0), 0);
  $("adm-kpis").innerHTML = `<div class="kpi"><div class="k">לקוחות</div><div class="v num">${real.length}</div></div><div class="kpi"><div class="k">פעילים השבוע</div><div class="v num good">${active}</div></div><div class="kpi"><div class="k">ק״ג שירדו (סה״כ)</div><div class="v num good">${lost.toFixed(1)}</div></div>`;
  renderRelations();
  const al = vis.filter(c => !c.self && !c.isCoach).map(c => ({ c, a: clientAlerts(c) })).filter(x => x.a.length);
  $("adm-alerts-sec").hidden = !al.length;
  $("adm-alerts").innerHTML = al.map(x => `<button type="button" class="alert" data-client="${esc(x.c.id)}"><span><b>${esc(x.c.name)}</b><br><span class="small bad">${x.a.map(esc).join(" · ")}</span></span><span class="muted">‹</span></button>`).join("");
  const shown = st.filter(({ c }) => !q || [c.name, c.username, c.email, c.phone].some(v => String(v || "").toLowerCase().includes(q)));
  $("adm-list").innerHTML = shown.length ? shown.sort((a, b) => b.s.logged - a.s.logged).map(({ c, s }) => {
    const status = s.logged === 0 ? ["mid", "לא פעיל"] : s.onTarget / s.logged >= 0.7 ? ["good", "בדרך הנכונה"] : ["bad", "צריך תשומת לב"];
    const tags = (c.self ? ' <span class="tag">אתה</span>' : c.isCoach ? ' <span class="tag">מאמן/ת</span>' : "") + (S.isAdmin && multiCoach() && !c.isCoach && c.coachId ? ` <span class="tag ctag">${esc(coachLabel(c.coachId))}</span>` : "");
    return `<button type="button" class="client" data-client="${esc(c.id)}"><span class="nm">${esc(c.name)}${tags}</span><span class="pill ${status[0]}">${status[1]}</span><span class="stats num"><span>משקל <b>${s.cur != null ? s.cur.toFixed(1) : "—"}</b></span><span>שינוי <b class="${s.chg == null ? "" : s.chg <= 0 ? "good" : "bad"}">${s.chg == null ? "—" : sg(s.chg)}</b></span><span>קצב <b class="${s.rate == null ? "" : s.rate <= 0 ? "good" : "bad"}">${s.rate == null ? "—" : sg(s.rate, 2) + "/שב׳"}</b></span><span>רישום <b>${s.logged}/7</b> ימים</span><span>ביעד <b>${s.onTarget}/${s.logged}</b></span><span>אחרון <b>${s.last ? heDate(s.last) : "—"}</b></span></span></button>`;
  }).join("") : `<div class="empty">${q ? "לא נמצא לקוח בשם הזה." : "עוד אין לקוחות. שלח להם את הקישור לאפליקציה."}</div>`;
}
function waLink(phone, text) {
  let n = String(phone || "").replace(/\D/g, ""); if (!n) return "";
  if (n.startsWith("0")) n = "972" + n.slice(1);
  return "https://wa.me/" + n + "?text=" + encodeURIComponent(text || "");
}
function updateWa() { const a = $("ad-wa"); const l = admCur && waLink(admCur.phone, $("ad-note").value.trim()); a.hidden = !l || !$("ad-note").value.trim(); if (l) { a.href = l; a.dataset.contact = admCur.id; } }
function renderContact(c) {
  const d = daysSince(lastContact(c)); $("ad-contact").textContent = c.self ? "" : d === 0 ? "קשר אחרון: היום" : `קשר אחרון: לפני ${d} ימים`;
}
const WI_TPL = ["כל הכבוד! 💪 ממשיכים בדיוק ככה", "ירידה יפה! מה לדעתך עבד הכי טוב השבוע?", "המשקל זז לאט וזה טבעי. השבוע נתמקד בחלבון ובמים, ונראה תזוזה", "שבוע מאתגר, קורה לכולם. בוא נדבר רגע ונכוון את השבוע הבא 🙏"];
function renderAdWeigh(c) {
  const ds = Object.keys(c.ctx.weighins).sort(); $("ad-wi-sec").hidden = !ds.length || c.self; if (!ds.length || c.self) return;
  const d = ds[ds.length - 1], w = c.ctx.weighins[d], prev = ds.length > 1 ? c.ctx.weighins[ds[ds.length - 2]] : null; const df = prev ? w.weight - prev.weight : null;
  const fs = fbAll.filter(f => f.client_id === c.id && f.kind === "weigh" && f.ref === d);
  $("ad-wi").innerHTML = `<div><b class="num">${Number(w.weight).toFixed(1)} ק״ג</b> <span class="muted small">${heDate(d)}</span> ${df == null ? "" : `<span class="num small ${df <= 0 ? "good" : "bad"}">${sg(df)}</span>`}</div>`
    + (fs.length ? fs.map(f => `<div class="fbm" style="margin-top:6px">💬 ${esc(f.body)} <span class="small muted">· ${esc(coachLabel(f.coach_id) || "")}</span></div>`).join("") + `<div class="small good" style="margin-top:6px">המשוב נשלח ✓</div>`
      : `<div class="chips" style="margin:8px 0">${WI_TPL.map((t, i) => `<button type="button" class="chip" data-witpl="${i}">${esc(t.split(" ").slice(0, 3).join(" "))}…</button>`).join("")}</div>
         <label class="f">המשוב שלך<textarea id="ad-wi-txt" rows="2" placeholder="כמה מילים אישיות, הלקוח יקבל התראה"></textarea></label>
         <div class="actions" style="margin-top:8px"><button class="btn small" type="button" id="ad-wi-send" data-date="${d}">שלח משוב</button></div>`);
}
$("ad-wi").addEventListener("click", async e => {
  const t = e.target.closest("[data-witpl]"); if (t) { $("ad-wi-txt").value = WI_TPL[+t.dataset.witpl]; $("ad-wi-txt").focus(); return; }
  if (e.target.id === "ad-wi-send" && admCur) { const body = $("ad-wi-txt").value.trim(); if (!body) return toast("כתוב כמה מילים"); e.target.disabled = true; const d = e.target.dataset.date; if (await sendFeedback({ client_id: admCur.id, kind: "weigh", ref: d, ref_date: d, body })) { toast("המשוב נשלח. הלקוח יקבל התראה 💬", 3000); renderAdWeigh(admCur); renderContact(admCur); } else e.target.disabled = false; }
});
async function sendFeedback(row) {
  const { data, error } = await sb.from("feedback").insert({ ...row, coach_id: S.uid }).select().maybeSingle();
  if (error) { toast("לא נשלח: " + errMsg(error)); return false; }
  fbAll.push(data || { ...row, coach_id: S.uid, created: new Date().toISOString() }); recordContact(row.client_id); return true;
}
const REACTS = ["🔥", "👏", "💪", "❤️"];
function renderAdMeals(c) {
  const list = []; for (let i = 0; i < 3; i++) { const d = addDays(todayStr(), -i); ((c.ctx.days[d] || {}).meals || []).slice().reverse().forEach(m => list.push({ d, m })); }
  $("ad-ml-sec").hidden = !list.length || c.self; if (!list.length || c.self) return;
  $("ad-ml").innerHTML = list.slice(0, 15).map(({ d, m }) => {
    const fs = fbAll.filter(f => f.client_id === c.id && f.kind === "meal" && f.ref === m.id);
    const when = (d === todayStr() ? "היום" : heDate(d)) + (m.t ? " " + new Date(m.t).toLocaleTimeString("he-IL", { hour: "2-digit", minute: "2-digit" }) : "");
    return `<div class="row mrow">${m.photo ? phImg(m.photo, "thumb", m.name) : ""}<div class="main"><div class="name">${esc(m.name)}</div><div class="meta num">${when} · ${fmt(m.kcal)} קק״ל · ${r0(m.protein)} ג׳ חלבון</div>
      ${fs.map(f => `<div class="fbm">${esc(f.emoji)} ${esc(f.body)}</div>`).join("")}
      <div class="reacts">${REACTS.map(r => `<button type="button" class="react${fs.some(f => f.emoji === r) ? " on" : ""}" data-react="${esc(m.id)}|${d}|${r}" aria-label="תגובה ${r}">${r}</button>`).join("")}<button type="button" class="react" data-cmt="${esc(m.id)}" aria-label="הוסף הערה">💬</button></div>
      <div class="cmt" id="cmt-${esc(m.id)}" hidden><input placeholder="הערה קצרה, למשל: צלחת מושלמת!" data-cmt-in="${esc(m.id)}|${d}"><button class="btn small" type="button" data-cmt-send="${esc(m.id)}|${d}">שלח</button></div></div></div>`;
  }).join("");
  hydratePhotos();
}
$("ad-ml").addEventListener("click", async e => {
  if (!admCur) return;
  const r = e.target.closest("[data-react]"); if (r) { const [id, d, emoji] = r.dataset.react.split("|"); if (r.classList.contains("on")) return; r.disabled = true; if (await sendFeedback({ client_id: admCur.id, kind: "meal", ref: id, ref_date: d, emoji })) { toast(`נשלח ${emoji}. הלקוח יקבל התראה`); renderAdMeals(admCur); renderContact(admCur); } else r.disabled = false; return; }
  const c = e.target.closest("[data-cmt]"); if (c) { const box = document.getElementById("cmt-" + c.dataset.cmt); box.hidden = !box.hidden; if (!box.hidden) box.querySelector("input").focus(); return; }
  const s2 = e.target.closest("[data-cmt-send]"); if (s2) { const [id, d] = s2.dataset.cmtSend.split("|"); const inp = document.querySelector(`[data-cmt-in="${s2.dataset.cmtSend}"]`); const body = inp.value.trim(); if (!body) return; s2.disabled = true; if (await sendFeedback({ client_id: admCur.id, kind: "meal", ref: id, ref_date: d, emoji: "💬", body })) { toast("ההערה נשלחה"); renderAdMeals(admCur); renderContact(admCur); } else s2.disabled = false; }
});
let makeCoachArm = false;
function openClient(id, keepScroll) {
  const c = clients.find(x => x.id === id); if (!c) return; admCur = c;
  $("adm-list-view").hidden = true; $("adm-detail").hidden = false; if (!keepScroll) window.scrollTo(0, 0);
  $("ad-name").textContent = c.name;
  $("ad-sub").textContent = [c.username ? "@" + c.username : "", c.email, c.phone, c.joined ? "הצטרף " + new Date(c.joined).toLocaleDateString("he-IL") : "", multiCoach() && c.coachId ? "מאמן/ת: " + coachLabel(c.coachId) : ""].filter(Boolean).join(" · ");
  const wl = !c.self && waLink(c.phone, `היי ${c.first || ""}, `); $("ad-wa-direct").hidden = !wl; if (wl) { $("ad-wa-direct").href = wl; $("ad-wa-direct").dataset.contact = c.id; }
  $("ad-talked").hidden = c.self; renderContact(c);
  $("ad-admin").hidden = !S.isAdmin || c.self || c.isCoach;
  if (!$("ad-admin").hidden) { $("ad-coach").innerHTML = coachesList.map(k => `<option value="${esc(k.id)}"${k.id === c.coachId ? " selected" : ""}>${esc(k.name)}${k.id === S.uid ? " (אני)" : ""}</option>`).join(""); makeCoachArm = false; $("ad-make-coach").textContent = "הפוך את החשבון הזה למאמן"; }
  $("ad-metrics").innerHTML = metricCards(c.ctx, "weight");
  drawChart($("ad-chart"), series(c.ctx, "weight"), { proj: (Number(c.ctx.settings.deficit) || 0) * 7 / 7700, goal: Number(c.ctx.settings.goalWeight) || null, id: "ad" });
  renderAdWeigh(c); renderAdMeals(c);
  let rows = ""; for (let i = 0; i < 14; i++) { const d = addDays(todayStr(), -i); const k = dayCalcC(c.ctx, d); if (!k.meals.length && !k.wks.length) { rows += `<tr><td>${heDate(d)}</td><td class="muted" colspan="5">לא נרשם</td></tr>`; continue; } const diff = k.eaten - k.budget; rows += `<tr><td>${heDate(d)}</td><td>${fmt(k.eaten)}</td><td>${fmt(k.budget)}</td><td class="${diff <= 100 ? "good" : "bad"}">${diff > 0 ? "+" : ""}${fmt(diff)}</td><td>${r0(k.prot)}</td><td class="good">${k.ex ? "+" + fmt(k.ex) : "—"}</td></tr>`; }
  $("ad-days").innerHTML = `<thead><tr><th>יום</th><th>נאכל</th><th>יעד</th><th>הפרש</th><th>חלבון</th><th>אימון</th></tr></thead><tbody>${rows}</tbody>`;
  const ph = Object.keys(c.ctx.weighins).sort().filter(d => c.ctx.weighins[d].photo);
  $("ad-ph-sec").hidden = !ph.length;
  $("ad-ph").innerHTML = ph.map(d => { const w = c.ctx.weighins[d]; return `<figure>${phImg(w.photo, "", "תמונת התקדמות " + heDate(d))}<figcaption class="num">${heDate(d)} · ${Number(w.weight).toFixed(1)} ק״ג</figcaption></figure>`; }).join("");
  hydratePhotos();
  const s = c.ctx.settings; $("ad-maint").value = s.maintenance ?? ""; $("ad-def").value = s.deficit ?? ""; $("ad-prot").value = s.proteinTarget ?? ""; $("ad-meals").value = s.mealsPerDay || 5; $("ad-goal").value = s.goalWeight ?? ""; $("ad-note").value = c.profile.coach_note || ""; $("ad-task").value = c.profile.week_task || "";
  $("ad-tpl").innerHTML = TEMPLATES.map((t, i) => `<button type="button" class="chip" data-tpl="${i}">${t[0]}</button>`).join("");
  updateWa();
}
$("ad-talked").onclick = async () => { if (!admCur) return; await recordContact(admCur.id); renderContact(admCur); toast("נרשם ✓"); };
$("ad-coach").addEventListener("change", async () => {
  if (!admCur) return; const coach_id = $("ad-coach").value;
  const { error } = await sb.from("profiles").update({ coach_id }).eq("id", admCur.id);
  if (error) return toast("לא הצלחתי לשייך: " + errMsg(error));
  admCur.coachId = coach_id; admCur.profile.coach_id = coach_id; toast(`${admCur.first || "הלקוח"} עכשיו אצל ${coachLabel(coach_id)}`); openClient(admCur.id, true);
});
$("ad-make-coach").onclick = async () => {
  if (!admCur) return;
  if (!makeCoachArm) { makeCoachArm = true; $("ad-make-coach").textContent = `בטוח? ${admCur.first || "החשבון"} י/תוכל לראות ולנהל לקוחות. לחץ שוב`; setTimeout(() => { makeCoachArm = false; $("ad-make-coach").textContent = "הפוך את החשבון הזה למאמן"; }, 5000); return; }
  const { error } = await sb.from("profiles").update({ role: "coach" }).eq("id", admCur.id);
  if (error) return toast("לא הצלחתי: " + errMsg(error));
  toast(`${admCur.first || "החשבון"} עכשיו מאמן/ת ✓ אפשר לשייך אליו/ה לקוחות`, 4000); $("adm-back").click(); loadAdmin();
};
$("adm-list").addEventListener("click", e => { const b = e.target.closest("[data-client]"); if (b) openClient(b.dataset.client); });
$("adm-q").addEventListener("input", () => renderAdmin());
$("adm-back").onclick = () => { $("adm-detail").hidden = true; $("adm-list-view").hidden = false; renderAdmin(); };
$("adm-refresh").onclick = loadAdmin;
$("adm-share").onclick = async () => {
  const url = appUrl() + "?coach=" + S.uid;
  const text = INVITE + url;
  try { if (navigator.share) { await navigator.share({ title: "FIT&VIBE", text }); return; } } catch (e) { return; }
  try { await navigator.clipboard.writeText(text); toast("ההזמנה הועתקה, אפשר להדביק בוואטסאפ"); } catch (e) { prompt("העתק את ההזמנה:", text); }
};
$("ad-note").addEventListener("input", updateWa);
$("ad-goals").addEventListener("submit", async e => {
  e.preventDefault(); if (!admCur) return; const n = id => { const v = $(id).value; return v === "" ? null : Number(v); };
  const settings = { ...admCur.ctx.settings, maintenance: n("ad-maint") || 2000, deficit: n("ad-def") ?? 0, proteinTarget: n("ad-prot"), mealsPerDay: n("ad-meals") || 5, goalWeight: n("ad-goal") };
  const note = $("ad-note").value.trim(), week_task = $("ad-task").value.trim();
  const row = { settings, coach_note: note, week_task };
  if (note && note !== (admCur.profile.coach_note || "")) row.coach_contact = new Date().toISOString();
  let { error } = await sb.from("profiles").update(row).eq("id", admCur.id);
  if (error && /week_task|coach_contact/.test(errMsg(error))) { delete row.week_task; delete row.coach_contact; ({ error } = await sb.from("profiles").update(row).eq("id", admCur.id)); }
  if (error) return toast("השמירה נכשלה: " + errMsg(error));
  admCur.ctx.settings = settings; Object.assign(admCur.profile, row);
  if (admCur.self) { S.settings = { ...S.settings, ...settings }; S.coachNote = note; S.weekTask = week_task; render(); }
  toast("נשמר ללקוח. הוא יראה את זה בפעם הבאה שייכנס"); updateWa(); renderContact(admCur);
});

/* ---------- smart coach, water, streaks, badges, reports ---------- */
const TIPS = [
  "שתה כוס מים לפני כל ארוחה. זה עוזר להרגיש שובע מהר יותר.",
  "שים חלבון בכל ארוחה. חלבון שומר על השריר ומשאיר אותך שבע יותר זמן.",
  "חצי צלחת ירקות. הרבה נפח, מעט קלוריות.",
  "תכנן מראש את ארוחת הערב. ככה קשה יותר להיגרר לנשנושים.",
  "שינה של 7 שעות ומעלה מורידה את הרעב למחרת. שינה היא חלק מהדיאטה.",
  "שקול את עצמך באותה שעה, בבוקר אחרי שירותים. ככה המספרים הכי מדויקים.",
  "משקל עולה ויורד מיום ליום בגלל מים. תסתכל על המגמה השבועית, לא על יום אחד.",
  "רוטב, שמן וטחינה הם קלוריות נסתרות. כף שמן זית היא כ-120 קלוריות.",
  "אכול לאט. לוקח למוח כ-20 דקות להבין שאתה שבע.",
  "יום פחות טוב לא מוחק שבוע טוב. מה שקובע זה מה שעושים ברוב הימים.",
  "הליכה של 30 דקות ביום שורפת כ-150 קלוריות ומשפרת מצב רוח.",
  "תרשום את מה שאכלת מיד אחרי האוכל. אחר כך שוכחים.",
  "שתייה מתוקה היא הדרך הכי מהירה לאכול קלוריות בלי לשים לב. עבור לזירו או למים עם לימון.",
  "רעב בין ארוחות? נסה קוטג׳, יוגורט חלבון או ירקות חתוכים.",
  "אימון כוח שומר על מסת השריר בזמן ירידה במשקל. אל תוותר עליו.",
  "שמור בבית רק מה שאתה רוצה לאכול. מה שלא בבית, לא נאכל.",
  "בארוחה בחוץ, הזמן מנה עם חלבון וסלט, ובקש את הרוטב בצד.",
  "אל תדלג על ארוחת בוקר אם זה גורם לך להתנפל על אוכל אחר כך.",
  "מצא מנה שאתה אוהב ובריאה, ושמור אותה כארוחה קבועה. זה חוסך המון זמן.",
  "התקדמות היא לא רק משקל. גם היקף מותניים ותחושה בבגדים הם תוצאה.",
  "כשבא לך מתוק, נסה קודם כוס מים ופרי. אם עדיין בא לך, קח מנה קטנה ותהנה בלי רגשות אשמה.",
  "תן לעצמך מחמאה על כל יום שרשמת. עקביות זה הסוד.",
  "שתה מים גם כשאתה לא צמא. צמא קל מתחפש לפעמים לרעב.",
  "אכילה מעט מדי מאטה את המטבוליזם ומגבירה התקפי רעב. גירעון מתון עדיף על גירעון קיצוני.",
];
const dayIdx = () => Math.floor((parseD(todayStr()) - new Date(2026, 0, 1)) / 864e5);
function maybeTip() {
  if (tryLS(() => localStorage.getItem(LS + "-tip")) === todayStr()) return;
  $("tip-text").textContent = TIPS[((dayIdx() % TIPS.length) + TIPS.length) % TIPS.length]; $("tip-ov").hidden = false;
}
$("tip-ok").onclick = () => { $("tip-ov").hidden = true; tryLS(() => localStorage.setItem(LS + "-tip", todayStr())); };

function trainMinutes(wks) { return wks.reduce((a, w) => a + (w.kind === "run" ? (paceMin(w.pace) || 6) * (Number(w.km) || 0) : Number(w.minutes) || 0), 0); }
function waterGoalC(ctx, date) { const kg = weightOnC(ctx, date); const wks = (ctx.days[date] || {}).workouts || []; return Math.max(6, Math.round((kg * 35 + trainMinutes(wks) * 10) / 250)); }
const waterGoal = d => waterGoalC(me(), d);
function renderWater() {
  const day = S.days[S.date] || {}; const n = Number(day.water) || 0, g = waterGoal(S.date); const total = Math.max(g, n);
  let h = ""; for (let i = 0; i < total; i++) h += `<button type="button" class="glass${i < n ? " on" : ""}" data-glass="${i + 1}" aria-label="${i + 1} כוסות"><svg viewBox="0 0 24 32"><rect x="5" y="${i < n ? 8 : 30}" width="14" height="${i < n ? 21 : 0}" rx="1"/><path d="M3 3h18l-2.5 26H5.5z"/></svg></button>`;
  $("glasses").innerHTML = h;
  $("water-txt").innerHTML = `<span class="${n >= g ? "good" : ""}">${n} מתוך ${g} כוסות</span> · ${((n * 250) / 1000).toFixed(2)} ליטר`;
}
function setWater(n) { const d = dayObj(S.date); d.water = Math.max(0, Math.min(30, n)); saveDay(S.date); }
$("w-plus").onclick = () => { setWater((Number((S.days[S.date] || {}).water) || 0) + 1); const g = waterGoal(S.date); if ((S.days[S.date].water) === g) toast("הגעת ליעד המים היומי!"); };
$("w-minus").onclick = () => setWater((Number((S.days[S.date] || {}).water) || 0) - 1);
$("glasses").addEventListener("click", e => { const b = e.target.closest("[data-glass]"); if (!b) return; const v = +b.dataset.glass; const cur = Number((S.days[S.date] || {}).water) || 0; setWater(v === cur ? v - 1 : v); });

function streakInfo(ctx) {
  const logged = d => ((ctx.days[d] || {}).meals || []).length > 0;
  let cur = 0, d = todayStr(); if (!logged(d)) d = addDays(d, -1); while (logged(d)) { cur++; d = addDays(d, -1); }
  const ds = Object.keys(ctx.days).filter(logged).sort(); let best = 0, run = 0, prev = null;
  ds.forEach(x => { run = prev && addDays(prev, 1) === x ? run + 1 : 1; best = Math.max(best, run); prev = x; });
  return { cur, best: Math.max(best, cur) };
}
function weekStats(ctx, endDate) {
  let logged = 0, onT = 0, kcal = 0, prot = 0, wk = 0, water = 0, wdays = 0;
  for (let i = 0; i < 7; i++) { const d = addDays(endDate, -i); const k = dayCalcC(ctx, d); wk += k.wks.length; const w = Number((ctx.days[d] || {}).water) || 0; if (w) { water += w; wdays++; } if (k.meals.length) { logged++; kcal += k.eaten; prot += k.prot; if (k.eaten <= k.budget + 100) onT++; } }
  const wts = series(ctx, "weight").filter(p => p.d <= endDate && p.d > addDays(endDate, -7)); const avgW = wts.length ? wts.reduce((a, p) => a + p.v, 0) / wts.length : null;
  return { logged, onT, kcal: logged ? kcal / logged : null, prot: logged ? prot / logged : null, wk, water: wdays ? water / wdays : null, avgW };
}
function nudgesFor() {
  const out = []; if (S.date !== todayStr()) return out;
  const c = dayCalc(S.date), h = new Date().getHours(), pt = Number(S.settings.proteinTarget) || 0;
  const water = Number((S.days[S.date] || {}).water) || 0, wg = waterGoal(S.date);
  const lastT = c.meals.reduce((a, m) => Math.max(a, m.t || 0), 0);
  if (false) out.push(["over", "warn", "עברת את היעד היום", `עברת את היעד ב-${fmt(-c.left)} קלוריות. זה קורה לכולם, ויום אחד לא מוחק את ההתקדמות. מחר חוזרים לשגרה, ואם בא לך, הליכה קלה של 20 דקות תאזן חלק.`]);
  else if (false) out.push(["fast", "warn", "שים לב לקצב", `אכלת כבר ${r0(c.eaten / c.budget * 100)}% מהיעד לפני הצהריים. להמשך היום כדאי לבחור מזונות נפחיים עם חלבון: סלט גדול, חזה עוף או קוטג׳.`]);
  if (!c.meals.length && h >= 11) out.push(["none", "info", "עוד לא רשמת היום", "רישום מוקדם עוזר לשמור על הקצב. לחץ על אחת הארוחות הקבועות שלך כדי להתחיל."]);
  else if (lastT && Date.now() - lastT > 5 * 36e5 && h >= 9 && h <= 21 && c.left > 200) out.push(["gap", "info", "הגיע הזמן לאכול", `עברו ${Math.floor((Date.now() - lastT) / 36e5)} שעות מהארוחה האחרונה. ארוחה קטנה עכשיו תשמור על אנרגיה ותמנע התקף רעב בערב.`]);
  if (pt && h >= 14 && pt - c.prot > 25) out.push(["prot", "info", `חסרים ${r0(pt - c.prot)} גר׳ חלבון`, "רעיונות קלים: קוטג׳ 5% (250 גר׳ = 27 גר׳ חלבון), טונה במים (קופסה = 29 גר׳), יוגורט חלבון (20 גר׳) או 2 ביצים (13 גר׳)."]);
  const expW = wg * Math.min(1, Math.max(0, (h - 7) / 14)); if (water < expW - 2) out.push(["water", "info", "זמן לשתות", `שתית ${water} כוסות מתוך ${wg}. כוס מים עכשיו תעזור גם לתחושת השובע.`]);
  if (h >= 20 && c.left > 500 && c.meals.length) out.push(["under", "info", "אכלת מעט היום", `נשארו לך ${fmt(c.left)} קלוריות. אכילה מעט מדי פוגעת בשריר ובמטבוליזם. כדאי ארוחת ערב עם חלבון.`]);
  if (!out.length && c.meals.length && (!pt || c.prot >= pt * 0.5)) out.push(["good", "good", "אתה בכיוון הנכון", "היום שלך נראה מצוין עד עכשיו. ממשיכים ככה!"]);
  const dis = tryLS(() => JSON.parse(localStorage.getItem(LS + "-dis-" + todayStr()) || "[]")) || [];
  return out.filter(n => !dis.includes(n[0])).slice(0, 2);
}
function renderCoach() {
  const st = streakInfo(me()); const ws = weekStats(me(), todayStr());
  $("streak-row").innerHTML = `<span class="schip">רצף <b class="num">${st.cur}</b> ימים</span><span class="schip">השבוע ביעד <b class="num">${ws.logged ? r0(ws.onT / 7 * 100) : 0}%</b></span>`;
  $("nudges").innerHTML = nudgesFor().map(n => `<div class="nudge ${n[1]}"><div><b>${esc(n[2])}</b>${esc(n[3])}${n[0] === "prot" || n[0] === "under" ? `<div style="margin-top:6px">${askBtn("", `היי ${coachName()}, מה כדאי לי לאכול עכשיו כדי ${n[0] === "prot" ? "להשלים חלבון" : "לא להישאר בגירעון גדול מדי"}?`)}</div>` : ""}</div><button type="button" class="x" data-dis="${n[0]}" aria-label="סגור">×</button></div>`).join("");
  renderWater();
  // evening / past-day summary
  const c = dayCalc(S.date); const isToday = S.date === todayStr(); const show = c.meals.length && (!isToday || new Date().getHours() >= 20);
  $("daysum-sec").hidden = !show; if (!show) return;
  const pt = Number(S.settings.proteinTarget) || 0, water = Number((S.days[S.date] || {}).water) || 0, wg = waterGoal(S.date);
  const win = [], imp = [];
  if (c.left >= -100) win.push("עמדת ביעד הקלורי"); else imp.push(`חריגה של ${fmt(-c.left)}. מחר נסה לתכנן מראש את ארוחת הערב.`);
  if (pt) { if (c.prot >= pt * 0.9) win.push(`חלבון: ${r0(c.prot)} גר׳, מעולה`); else imp.push(`חלבון ${r0(c.prot)} מתוך ${pt}. מחר הוסף מנת חלבון לארוחת הבוקר.`); }
  if (water >= wg) win.push("שתית מספיק מים"); else imp.push(`מים: ${water} מתוך ${wg} כוסות. שים בקבוק ליד המחשב או בתיק.`);
  if (c.wks.length) win.push("עשית אימון"); 
  if (c.meals.length >= 3) win.push("רשמת את כל היום");
  $("daysum").innerHTML = (win.length ? `<div><b class="good">מה הלך טוב</b><ul class="w">${win.map(x => `<li>${esc(x)}</li>`).join("")}</ul></div>` : "") + (imp.length ? `<div><b style="color:var(--accent2)">מה לשפר מחר</b><ul class="i">${imp.map(x => `<li>${esc(x)}</li>`).join("")}</ul></div>` : `<div class="good">יום מושלם. כל הכבוד!</div>`);
}
$("nudges").addEventListener("click", e => { const b = e.target.closest("[data-dis]"); if (!b) return; const k = LS + "-dis-" + todayStr(); const dis = tryLS(() => JSON.parse(localStorage.getItem(k) || "[]")) || []; dis.push(b.dataset.dis); tryLS(() => localStorage.setItem(k, JSON.stringify(dis))); renderCoach(); });

const BADGES = [
  ["first", "1", "ארוחה ראשונה", s => s.meals >= 1], ["s3", "3", "רצף 3 ימים", s => s.best >= 3], ["s7", "7", "שבוע רצוף", s => s.best >= 7], ["s14", "14", "שבועיים רצופים", s => s.best >= 14], ["s30", "30", "חודש רצוף", s => s.best >= 30],
  ["p5", "P", "5 ימי חלבון ביעד", s => s.protDays >= 5], ["w5", "H₂O", "5 ימי מים ביעד", s => s.waterDays >= 5], ["t10", "10", "10 אימונים", s => s.workouts >= 10],
  ["k1", "1kg", "ק״ג ראשון ירד", s => s.lost >= 1], ["k3", "3kg", "3 ק״ג ירדו", s => s.lost >= 3], ["k5", "5kg", "5 ק״ג ירדו", s => s.lost >= 5], ["k10", "10kg", "10 ק״ג ירדו", s => s.lost >= 10], ["wi10", "W10", "10 שקילות", s => s.weighins >= 10],
];
function badgeStats(ctx) {
  const st = streakInfo(ctx); let meals = 0, protDays = 0, waterDays = 0, workouts = 0; const pt = Number(ctx.settings.proteinTarget) || 0;
  Object.keys(ctx.days).forEach(d => { const k = dayCalcC(ctx, d); meals += k.meals.length; workouts += k.wks.length; if (pt && k.prot >= pt) protDays++; if ((Number(ctx.days[d].water) || 0) >= waterGoalC(ctx, d)) waterDays++; });
  const w = series(ctx, "weight"); const lost = w.length ? w[0].v - Math.min(...w.map(p => p.v)) : 0;
  return { meals, best: st.best, protDays, waterDays, workouts, lost, weighins: w.length };
}
function renderBodyExtras() {
  const ctx = me(); const s = badgeStats(ctx); const got = BADGES.filter(b => b[3](s)).length;
  $("badge-count").textContent = `${got} מתוך ${BADGES.length}`;
  $("badges").innerHTML = BADGES.map(b => `<div class="badge${b[3](s) ? " on" : ""}"><span class="medal">${esc(b[1])}</span>${esc(b[2])}</div>`).join("");
  const a = weekStats(ctx, todayStr()), p = weekStats(ctx, addDays(todayStr(), -7));
  const dW = a.avgW != null && p.avgW != null ? a.avgW - p.avgW : null;
  $("report").innerHTML = [
    ["משקל ממוצע", a.avgW != null ? a.avgW.toFixed(1) : "—", dW == null ? "" : `<span class="${dW <= 0 ? "good" : "bad"}">${sg(dW)} משבוע שעבר</span>`],
    ["ימים ביעד", `${a.onT}/7`, `<span class="muted">${a.logged} ימים עם רישום</span>`],
    ["ממוצע קלוריות", a.kcal != null ? fmt(a.kcal) : "—", ""], ["ממוצע חלבון", a.prot != null ? r0(a.prot) + " גר׳" : "—", ""],
    ["אימונים", String(a.wk), p.wk ? `<span class="muted">שבוע שעבר: ${p.wk}</span>` : ""], ["מים (ממוצע)", a.water != null ? a.water.toFixed(1) + " כוסות" : "—", ""],
  ].map(r => `<div class="kpi"><div class="k">${r[0]}</div><div class="v num">${r[1]}</div><div class="small">${r[2]}</div></div>`).join("");
  // smart adjust
  const sug = smartAdjust(ctx); $("smart-adj").hidden = !sug;
  if (sug) $("smart-adj").innerHTML = `<b style="color:#5AA9FF">התאמה חכמה של היעד</b><br>לפי השקילות והרישום של ${sug.days} הימים האחרונים, המטבוליזם שלך בפועל הוא כ-<b>${fmt(sug.implied)}</b> קלוריות (כרגע מוגדר ${fmt(sug.cur)}). <div class="actions" style="margin-top:8px"><button class="btn small" type="button" id="adj-yes">עדכן ל-${fmt(sug.implied)}</button><button class="btn small ghost" type="button" id="adj-no">לא עכשיו</button></div>`;
  const ph = Object.keys(S.weighins).sort().filter(d => S.weighins[d].photo);
  $("ptgal-sec").hidden = !ph.length;
  $("ptgal").innerHTML = ph.map(d => { const w = S.weighins[d]; return `<figure>${phImg(w.photo, "", "תמונת התקדמות " + heDate(d))}<figcaption class="num">${heDate(d)} · ${Number(w.weight).toFixed(1)} ק״ג</figcaption></figure>`; }).join("");
  hydratePhotos();
}
function smartAdjust(ctx) {
  if (tryLS(() => localStorage.getItem(LS + "-adjno")) === todayStr()) return null;
  const from = addDays(todayStr(), -21); const w = series(ctx, "weight").filter(p => p.d >= from); if (w.length < 2 || (parseD(w[w.length - 1].d) - parseD(w[0].d)) / 864e5 < 10) return null;
  let n = 0, eat = 0, ex = 0; for (let i = 1; i <= 21; i++) { const k = dayCalcC(ctx, addDays(todayStr(), -i)); if (k.meals.length) { n++; eat += k.eaten; ex += k.ex; } }
  if (n < 10) return null; const rate = weeklyRate(w); if (rate == null) return null;
  const implied = Math.round((eat / n - ex / n - rate * 7700 / 7) / 10) * 10; const cur = Number(ctx.settings.maintenance) || 2150;
  if (Math.abs(implied - cur) < 100 || implied < 1200 || implied > 4500) return null;
  return { implied, cur, days: 21 };
}
$("smart-adj").addEventListener("click", e => { if (e.target.id === "adj-yes") { const s = smartAdjust(me()); if (s) { S.settings.maintenance = s.implied; saveSettings(); toast("המטבוליזם עודכן"); } } if (e.target.id === "adj-no") { tryLS(() => localStorage.setItem(LS + "-adjno", todayStr())); renderBodyExtras(); } });

/* celebration */
function celebrate(big, text) {
  $("cel-big").textContent = big; $("cel-text").textContent = text; $("cel-ov").hidden = false;
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const cv = $("confetti"); cv.hidden = false; const ctx = cv.getContext("2d"); cv.width = innerWidth; cv.height = innerHeight;
  const cols = ["#FF6A2B", "#FFA03A", "#35D68A", "#F3F4F6"]; const ps = Array.from({ length: 140 }, () => ({ x: Math.random() * cv.width, y: -20 - Math.random() * cv.height * .5, vx: (Math.random() - .5) * 3, vy: 2 + Math.random() * 4, r: Math.random() * 6.28, c: cols[Math.random() * 4 | 0], s: 5 + Math.random() * 6 }));
  const t0 = performance.now(); (function f(t) { ctx.clearRect(0, 0, cv.width, cv.height); ps.forEach(p => { p.x += p.vx; p.y += p.vy; p.r += .1; ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.r); ctx.fillStyle = p.c; ctx.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2); ctx.restore(); }); if (t - t0 < 3000) requestAnimationFrame(f); else cv.hidden = true; })(t0);
}
$("cel-ok").onclick = () => { $("cel-ov").hidden = true; $("confetti").hidden = true; };
function checkKgMilestone(prevMin, newW) { const w = series(me(), "weight"); if (!w.length) return; const start = w[0].v; const before = Math.floor(start - prevMin), after = Math.floor(start - newW); if (after >= 1 && after > before) celebrate(`-${after} ק״ג`, `ירדת ${after} ק״ג מתחילת הדרך. זו התוצאה של העקביות שלך, ממשיכים!`); }

/* fast logging */
let ydayArmed = false;
$("same-yday").onclick = () => {
  const y = (S.days[addDays(S.date, -1)] || {}).meals || []; if (!y.length) return toast("אין ארוחות ביום הקודם");
  if (!ydayArmed) { ydayArmed = true; $("same-yday").textContent = `להעתיק ${y.length} ארוחות? לחץ שוב`; setTimeout(() => { ydayArmed = false; $("same-yday").textContent = "כמו אתמול"; }, 4000); return; }
  ydayArmed = false; $("same-yday").textContent = "כמו אתמול";
  const d = dayObj(S.date); y.forEach(m => d.meals.push({ id: uid(), name: m.name, kcal: m.kcal, protein: m.protein, t: Date.now(), ...(m.items ? { items: m.items } : {}) })); saveDay(S.date); toast(`הועתקו ${y.length} ארוחות מאתמול`);
};
function savedMeals() { return S.saved || []; }
$("meal-list").addEventListener("click", e => {
  const b = e.target.closest("[data-fav]"); if (!b) return; const m = ((S.days[S.date] || {}).meals || []).find(x => x.id === b.dataset.fav); if (!m) return;
  let list = savedMeals().slice(); const i = list.findIndex(x => x.name === m.name);
  if (i >= 0) { list.splice(i, 1); toast("הוסר מהארוחות השמורות"); } else { list.unshift({ name: m.name, kcal: m.kcal, protein: m.protein }); list = list.slice(0, 12); toast("נשמר. מעכשיו זה בלחיצה אחת"); }
  S.saved = list; saveProfile({ saved: list }); renderToday();
});
/* coach alerts + templates */
function clientAlerts(c) {
  const out = []; const logged = d => ((c.ctx.days[d] || {}).meals || []).length > 0;
  if (!logged(todayStr()) && !logged(addDays(todayStr(), -1))) out.push("לא רשם כבר יומיים");
  const w = series(c.ctx, "weight").filter(p => p.d >= addDays(todayStr(), -21)); const r = weeklyRate(w); if (w.length >= 3 && r != null && r > -0.1) out.push("המשקל תקוע");
  let over = 0; for (let i = 1; i <= 3; i++) { const k = dayCalcC(c.ctx, addDays(todayStr(), -i)); if (k.meals.length && k.eaten > k.budget + 150) over++; } if (over === 3) out.push("חורג מהיעד 3 ימים");
  return out;
}
const TEMPLATES = [
  ["חיזוק", n => `${n}, אני רואה את ההשקעה שלך השבוע. ממשיכים ככה, התוצאות בדרך!`],
  ["לא רשם", n => `היי ${n}, לא ראיתי רישום כבר כמה ימים. הכל בסדר? גם יום לא מושלם שווה רישום, ככה נוכל לכוון יחד.`],
  ["משקל תקוע", n => `${n}, המשקל קצת נתקע וזה לגמרי טבעי. השבוע נוריד 150 קלוריות ביום ונוסיף 2 הליכות של 30 דקות.`],
  ["חלבון", n => `${n}, שים לב לחלבון. נסה להוסיף מנת חלבון לכל ארוחה: קוטג׳, טונה, יוגורט חלבון או ביצים.`],
  ["מים", n => `${n}, אל תשכח לשתות. המטרה שלך היא לפחות 10 כוסות ביום.`],
  ["חריגות", n => `${n}, היו כמה ימים מעל היעד. בוא נתכנן מראש את ארוחת הערב וננסה להשאיר כ-400 קלוריות לסוף היום.`],
];

let wiPhoto = null;
$("wi-photo").addEventListener("change", async e => { const f = e.target.files && e.target.files[0]; if (!f) return; wiPhoto = await shrink(f); $("wi-photo-prev").src = URL.createObjectURL(wiPhoto); $("wi-photo-prev").hidden = false; e.target.value = ""; });
$("adm-alerts").addEventListener("click", e => { const b = e.target.closest("[data-client]"); if (b) openClient(b.dataset.client); });
$("ad-tpl").addEventListener("click", e => { const b = e.target.closest("[data-tpl]"); if (!b || !admCur) return; $("ad-note").value = TEMPLATES[+b.dataset.tpl][1]((admCur.name || "").split(" ")[0] || "היי"); $("ad-note").focus(); updateWa(); });
let allPresets = [];

/* ---------- login, sign-up, boot ---------- */
const HE_ERR = [
  [/invalid login credentials/i, "שם משתמש או סיסמה לא נכונים"],
  [/already registered|already been registered/i, "המייל הזה כבר רשום. נסה להיכנס או לאפס סיסמה"],
  [/database error saving new user|duplicate key/i, "שם המשתמש תפוס, בחר שם אחר"],
  [/email not confirmed/i, "צריך לאשר את המייל קודם. בדוק את תיבת הדואר"],
  [/rate limit|too many/i, "יותר מדי ניסיונות. נסה שוב בעוד כמה דקות"],
  [/password should be at least/i, "הסיסמה צריכה להיות לפחות 6 תווים"],
  [/invalid email|unable to validate email/i, "כתובת המייל לא תקינה"],
  [/failed to fetch|network/i, "אין חיבור לשרת. בדוק אינטרנט ונסה שוב"],
];
const heErr = e => { const m = errMsg(e); const hit = HE_ERR.find(([re]) => re.test(m)); return hit ? hit[1] : m; };
const appUrl = () => location.origin + location.pathname.replace(/index\.html$/, "");
function authView(v) {
  ["in", "up", "forgot", "newpw", "wait"].forEach(k => $("f-" + k).hidden = k !== v);
  $("auth-tabs").hidden = v === "forgot" || v === "newpw" || v === "wait";
  document.querySelectorAll("[data-auth]").forEach(b => b.setAttribute("aria-pressed", b.dataset.auth === v ? "true" : "false"));
  document.querySelectorAll(".login .err").forEach(el => { el.textContent = ""; el.classList.remove("good"); });
}
function showLogin(v) { refreshInstallButtons(); $("splash").hidden = true; $("app").hidden = true; $("tabs").hidden = true; $("login").hidden = false; authView(v || "in"); }
const busyBtn = (form, on) => { const b = form.querySelector("button[type=submit]"); if (b) b.disabled = on; };
document.querySelectorAll("[data-auth]").forEach(b => b.onclick = () => { authView(b.dataset.auth); if (b.dataset.auth === "up") loadCoachChoices(); });
const urlCoach = (new URLSearchParams(location.search).get("coach") || "").replace(/[^0-9a-fA-F-]/g, "");
let coachChoicesLoaded = false;
async function loadCoachChoices() {
  if (coachChoicesLoaded || !sb) return;
  try {
    const { data, error } = await sb.rpc("list_coaches"); if (error || !data) return; coachChoicesLoaded = true;
    if (data.length < 2) return;
    $("up-coach").innerHTML = `<option value="">בחר/י מאמן</option>` + data.map(c => `<option value="${esc(c.id)}"${c.id === urlCoach ? " selected" : ""}>${esc(c.name)}</option>`).join("");
    $("up-coach").required = true; $("up-coach-l").hidden = false;
  } catch (_) {}
}
$("go-forgot").onclick = () => { authView("forgot"); const v = $("in-id").value.trim(); if (v.includes("@")) $("fg-email").value = v; };
$("fg-back").onclick = () => authView("in");

$("f-in").addEventListener("submit", async e => {
  e.preventDefault(); const f = e.target; busyBtn(f, true); $("in-err").textContent = "";
  try {
    const ident = $("in-id").value.trim();
    let email = ident;
    if (!ident.includes("@")) { const { data, error } = await sb.rpc("email_for_login", { ident }); if (error) throw error; if (!data) throw new Error("לא מצאתי שם משתמש כזה"); email = data; }
    const { error } = await sb.auth.signInWithPassword({ email, password: $("in-pw").value });
    if (error) throw error;
  } catch (err) { $("in-err").textContent = heErr(err); }
  finally { busyBtn(f, false); }
});
const pwRules = pw => ({ len: pw.length >= 8, let: /[A-Za-z]/.test(pw), num: /\d/.test(pw) });
$("up-pw").addEventListener("input", () => { const r = pwRules($("up-pw").value); document.querySelectorAll("#pw-rules [data-r]").forEach(li => li.classList.toggle("ok", !!r[li.dataset.r])); });
$("f-up").addEventListener("submit", async e => {
  e.preventDefault(); const f = e.target; busyBtn(f, true); $("up-err").textContent = "";
  try {
    const pw = $("up-pw").value; const r = pwRules(pw);
    if (!r.len || !r.let || !r.num) throw new Error("הסיסמה צריכה לפחות 8 תווים, עם אות באנגלית ומספר");
    if (pw !== $("up-pw2").value) throw new Error("שתי הסיסמאות לא זהות");
    const first_name = $("up-first").value.trim(), last_name = $("up-last").value.trim(), phone = $("up-phone").value.trim();
    if (phone.replace(/\D/g, "").length < 9) throw new Error("מספר הטלפון לא תקין");
    const { data, error } = await sb.auth.signUp({ email: $("up-email").value.trim(), password: pw, options: { emailRedirectTo: appUrl(), data: { first_name, last_name, full_name: (first_name + " " + last_name).trim(), phone, coach_id: $("up-coach").value || urlCoach || null } } });
    if (error) throw error;
    if (!data.session) { $("up-err").classList.add("good"); $("up-err").textContent = "נשלח אליך מייל לאישור. לחץ על הקישור במייל ואז היכנס."; }
  } catch (err) { $("up-err").textContent = heErr(err); }
  finally { busyBtn(f, false); }
});
$("f-forgot").addEventListener("submit", async e => {
  e.preventDefault(); const f = e.target; busyBtn(f, true);
  const { error } = await sb.auth.resetPasswordForEmail($("fg-email").value.trim(), { redirectTo: appUrl() });
  busyBtn(f, false);
  if (error) $("fg-err").textContent = heErr(error); else { $("fg-err").classList.add("good"); $("fg-err").textContent = "אם המייל רשום, נשלח אליו קישור לאיפוס. בדוק גם בספאם."; }
});
$("f-newpw").addEventListener("submit", async e => {
  e.preventDefault(); const f = e.target; busyBtn(f, true);
  const { error } = await sb.auth.updateUser({ password: $("np-pw").value });
  busyBtn(f, false);
  if (error) { $("np-err").textContent = heErr(error); return; }
  recovering = false; history.replaceState(null, "", appUrl()); toast("הסיסמה עודכנה");
  const { data } = await sb.auth.getSession(); if (data.session) startApp(data.session.user);
});
$("logout").onclick = async () => { await sb.auth.signOut(); tryLS(() => localStorage.removeItem(LS + "-tab")); location.replace(appUrl()); };

function renderAccount() {
  $("acct-name").textContent = S.name || S.username || "";
  $("acct-sub").textContent = [S.username ? "@" + S.username : "", S.email].filter(Boolean).join(" · ");
  const s = S.settings; $("onboard").hidden = !!(s.height && s.age && s.weight);
}
/* ---------- add to home screen ---------- */
const UA = navigator.userAgent;
const isIOS = /iphone|ipad|ipod/i.test(UA) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const isAndroid = /android/i.test(UA);
const inApp = /FBAN|FBAV|Instagram|WhatsApp|Line\/|TikTok|Snapchat|GSA\//i.test(UA);
const iosOther = isIOS && /CriOS|FxiOS|EdgiOS|OPiOS/i.test(UA);
const isStandalone = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
const SVG_SHARE = `<span class="ico"><svg viewBox="0 0 24 24"><path d="M12 3v12"/><path d="M8 7l4-4 4 4"/><path d="M5 11v9h14v-9"/></svg></span>`;
const SVG_PLUS = `<span class="ico"><svg viewBox="0 0 24 24"><rect x="4" y="4" width="16" height="16" rx="4"/><path d="M12 8v8M8 12h8"/></svg></span>`;
const SVG_DOTS = `<span class="ico"><svg viewBox="0 0 24 24"><circle cx="12" cy="5" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="12" cy="19" r="1.2"/></svg></span>`;
let deferredInstall = null;
function installGuideHTML() {
  const link = `<div class="copyrow"><span style="flex:1" dir="ltr">${esc(appUrl())}</span><button class="btn small ghost" type="button" id="inst-copy">העתק</button></div>`;
  if (inApp) return `<div class="warn">פתחת את הקישור מתוך אפליקציה אחרת (וואטסאפ, אינסטגרם וכו׳). משם אי אפשר להוסיף למסך הבית.</div>
    <ol class="steps"><li><span>לחץ על ${SVG_DOTS} או על החץ בפינת המסך ובחר <b>${isIOS ? "פתח בספארי" : "פתח בדפדפן"}</b>.<br><span class="small muted">או העתק את הקישור והדבק ב${isIOS ? "ספארי" : "כרום"}:</span></span></li></ol>${link}`;
  if (isIOS) return `${iosOther ? `<div class="warn">הכי טוב לעשות את זה ב<b>ספארי</b>. אם זה לא עובד כאן, העתק את הקישור ופתח בספארי.</div>${link}` : ""}
    <ol class="steps">
      <li><span>לחץ על כפתור השיתוף ${SVG_SHARE} ${iosOther ? "(למעלה ליד שורת הכתובת)" : "(בתחתית המסך, או למעלה ליד הכתובת)"}.</span></li>
      <li><span>גלול למטה ובחר <b>הוסף למסך הבית</b> ${SVG_PLUS}</span></li>
      <li><span>לחץ <b>הוסף</b> בפינה. זהו! האייקון של FIT&amp;VIBE יופיע במסך הבית.</span></li>
    </ol>`;
  if (isAndroid) return deferredInstall ? `<p style="margin:0">לחיצה אחת והאפליקציה אצלך במסך הבית:</p><button class="btn wide" type="button" id="inst-go">📲 התקן עכשיו</button>`
    : `<ol class="steps"><li><span>בכרום, לחץ על ${SVG_DOTS} למעלה בפינה.</span></li><li><span>בחר <b>הוסף למסך הבית</b> או <b>התקן אפליקציה</b>.</span></li><li><span>לחץ <b>הוסף</b> / <b>התקן</b>. זהו!</span></li></ol>`;
  return `<p style="margin:0">הכי נוח מהטלפון: פתח את הקישור בטלפון ותוסיף למסך הבית.</p>${link}${deferredInstall ? `<button class="btn wide" type="button" id="inst-go">התקן במחשב</button>` : ""}`;
}
function openInstall() { $("inst-body").innerHTML = installGuideHTML(); $("inst-ov").hidden = false; }
$("inst-close").onclick = () => $("inst-ov").hidden = true;
$("inst-ov").addEventListener("click", async e => {
  if (e.target.id === "inst-ov") $("inst-ov").hidden = true;
  if (e.target.id === "inst-go" && deferredInstall) { deferredInstall.prompt(); const r = await deferredInstall.userChoice.catch(() => null); deferredInstall = null; $("inst-ov").hidden = true; if (r && r.outcome === "accepted") toast("מותקן! חפש את האייקון במסך הבית"); }
  if (e.target.id === "inst-copy") { try { await navigator.clipboard.writeText(appUrl()); toast("הקישור הועתק"); } catch (_) { prompt("העתק את הקישור:", appUrl()); } }
});
document.addEventListener("click", e => { if (e.target.closest("[data-install]")) openInstall(); });
function refreshInstallButtons() { const show = !isStandalone(); document.querySelectorAll("[data-install]").forEach(b => b.hidden = !show); }
function installTip() {
  refreshInstallButtons();
  if (isStandalone() || tryLS(() => localStorage.getItem(LS + "-noinstall"))) return;
  if (!isIOS && !isAndroid && !deferredInstall) return;
  const el = $("install-tip");
  el.innerHTML = `<b style="color:#5AA9FF">📲 שמור את FIT&amp;VIBE במסך הבית</b> ותפתח כמו אפליקציה, בלחיצה אחת. <div class="actions" style="margin-top:8px"><button class="btn small" type="button" data-install>איך עושים?</button><button class="linkbtn" type="button" id="inst-x">לא עכשיו</button></div>`;
  el.hidden = false;
  $("inst-x").onclick = () => { tryLS(() => localStorage.setItem(LS + "-noinstall", "1")); el.hidden = true; };
}
addEventListener("beforeinstallprompt", e => { e.preventDefault(); deferredInstall = e; refreshInstallButtons(); if (!$("app").hidden) installTip(); });
addEventListener("appinstalled", () => { deferredInstall = null; $("install-tip").hidden = true; refreshInstallButtons(); });

let started = false, recovering = /type=recovery/.test(location.hash);
async function startApp(user) {
  if (started) return; started = true;
  S.uid = user.id;
  $("login").hidden = true; $("splash").hidden = false;
  try { await loadMine(); }
  catch (e) { started = false; $("splash").hidden = true; showLogin("in"); $("in-err").textContent = "לא הצלחתי לטעון את החשבון: " + heErr(e); return; }
  if (S.status !== "approved") { showWait(); return; }
  $("splash").hidden = true; $("app").hidden = false; $("tabs").hidden = false;
  $("tab-admin").hidden = !S.isOwner;
  S.tab = tryLS(() => localStorage.getItem(LS + "-tab")) || "today"; if (S.tab === "admin" && !S.isOwner) S.tab = "today";
  render(); renderPlate(); renderFoods(); renderAccount(); setTab(S.tab);
  installTip(); renderReminders();
  setTimeout(maybeTip, 900);
  if (S.isOwner) { checkPending(true); setInterval(() => checkPending(false), 60e3); document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") checkPending(false); }); }
}
/* smart reminders (web push) */
const pushOK = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
const b64u = s => { const p = "=".repeat((4 - s.length % 4) % 4); const r = atob((s + p).replace(/-/g, "+").replace(/_/g, "/")); return Uint8Array.from(r, c => c.charCodeAt(0)); };
async function currentSub() { try { const reg = await navigator.serviceWorker.ready; return await reg.pushManager.getSubscription(); } catch (_) { return null; } }
async function renderReminders() {
  const st = $("rem-state"), on = $("rem-on"), off = $("rem-off"), tip = $("rem-tip");
  const needInstall = isIOS && !isStandalone();
  let active = false;
  if (!pushOK() || needInstall) {
    st.textContent = needInstall ? "באייפון התזכורות עובדות רק אחרי ששומרים את האפליקציה במסך הבית ופותחים אותה משם." : "הדפדפן הזה לא תומך בתזכורות. נסה מכרום או מהאפליקציה במסך הבית.";
    on.textContent = needInstall ? "📲 קודם: הוסף למסך הבית" : "הפעל תזכורות"; on.hidden = !needInstall; off.hidden = true;
  } else {
    const sub = await currentSub(); active = !!sub && Notification.permission === "granted";
    st.textContent = active ? "התזכורות פעילות במכשיר הזה ✓" : Notification.permission === "denied" ? "ההתראות חסומות בהגדרות הטלפון לאתר הזה. אפשר לאשר אותן מחדש בהגדרות." : "התזכורות כבויות.";
    on.textContent = "הפעל תזכורות"; on.hidden = active || Notification.permission === "denied"; off.hidden = !active;
  }
  const dis = tryLS(() => localStorage.getItem(LS + "-noremtip"));
  tip.hidden = active || dis || S.isOwner || (!pushOK() && !needInstall) || (pushOK() && Notification.permission === "denied");
  if (!tip.hidden) tip.innerHTML = `<b style="color:#5AA9FF">🔔 רוצה תזכורות חכמות?</b> עד 3 ביום, רק כשצריך: שייק בוקר, שייק לילה, מים וקצב. <div class="actions" style="margin-top:8px"><button class="btn small" type="button" id="rem-tip-on">${needInstall ? "📲 קודם: הוסף למסך הבית" : "הפעל"}</button><button class="linkbtn" type="button" id="rem-tip-x">לא עכשיו</button></div>`;
}
async function enableReminders() {
  if (isIOS && !isStandalone()) return openInstall();
  if (!pushOK()) return toast("הדפדפן הזה לא תומך בתזכורות");
  const perm = await Notification.requestPermission(); if (perm !== "granted") { renderReminders(); return toast("לא אושרו התראות"); }
  const { data: key, error } = await sb.rpc("vapid_public_key"); if (error || !key) return toast("התזכורות עוד לא הופעלו בשרת. נסה שוב בעוד כמה דקות");
  try {
    const reg = await navigator.serviceWorker.ready;
    const sub = (await reg.pushManager.getSubscription()) || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64u(key) });
    const j = sub.toJSON();
    const { error: e2 } = await sb.from("push_subs").upsert({ endpoint: j.endpoint, user_id: S.uid, p256dh: j.keys.p256dh, auth: j.keys.auth }, { onConflict: "endpoint" });
    if (e2) throw e2;
    if (S.settings.notify === false) { S.settings.notify = true; saveSettings(); }
    toast("התזכורות הופעלו 🔔");
    try { reg.showNotification("FIT&VIBE 🔔", { body: "מעולה! ככה ייראו התזכורות. נשלח רק כשצריך, עד 3 ביום.", icon: "icons/icon-192.png", tag: "welcome", lang: "he", dir: "rtl" }); } catch (_) {}
  } catch (e) { toast("לא הצלחתי להפעיל: " + errMsg(e)); }
  renderReminders();
}
async function disableReminders() {
  const sub = await currentSub();
  if (sub) { await sb.from("push_subs").delete().eq("endpoint", sub.endpoint); try { await sub.unsubscribe(); } catch (_) {} }
  toast("התזכורות כובו במכשיר הזה"); renderReminders();
}
$("rem-on").onclick = enableReminders; $("rem-off").onclick = disableReminders;
$("rem-tip").addEventListener("click", e => { if (e.target.id === "rem-tip-on") enableReminders(); if (e.target.id === "rem-tip-x") { tryLS(() => localStorage.setItem(LS + "-noremtip", "1")); $("rem-tip").hidden = true; } });

/* waiting for the coach's approval */
function showWait() {
  showLogin("wait");
  $("wait-name").textContent = S.name.split(" ")[0] || "";
  const rej = S.status === "rejected";
  $("wait-title").textContent = rej ? "הבקשה לא אושרה" : "הבקשה נשלחה ⏳";
  $("wait-text").innerHTML = rej ? "המאמן לא אישר את ההרשמה. אם זו טעות, פנה אליו ישירות." : `תודה <b>${esc(S.name.split(" ")[0] || "")}</b>! הבקשה שלך להצטרף ל-FIT&amp;VIBE נשלחה ל${S.coach && S.coach.name ? esc(S.coach.name) : "מאמן"}. ברגע שהבקשה תאושר, תוכל להיכנס ולהתחיל.`;
  $("wait-check").hidden = rej;
}
$("wait-check").onclick = async () => {
  const b = $("wait-check"); b.disabled = true;
  try { const { data } = await sb.from("profiles").select("status").eq("id", S.uid).maybeSingle(); if (data && data.status === "approved") { started = false; const { data: s } = await sb.auth.getSession(); if (s.session) return startApp(s.session.user); } else toast("עוד לא אושר. ננסה שוב עוד מעט"); }
  catch (e) { toast("אין חיבור, נסה שוב"); } finally { b.disabled = false; }
};
$("wait-out").onclick = () => $("logout").click();

(function boot() {
  if ("serviceWorker" in navigator) {
    // Pick up new versions automatically: check for an update whenever the app is opened again, then reload once.
    const hadController = !!navigator.serviceWorker.controller; let reloading = false, pendingReload = false;
    const reloadNow = () => { if (reloading) return; reloading = true; location.reload(); };
    navigator.serviceWorker.addEventListener("controllerchange", () => { if (!hadController) return; if (plate.length || pendingPhoto) pendingReload = true; else reloadNow(); });
    navigator.serviceWorker.register("sw.js", { updateViaCache: "none" }).then(reg => {
      const check = () => reg.update().catch(() => {});
      document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") check(); else if (pendingReload) reloadNow(); });
      setInterval(check, 30 * 60e3);
    }).catch(() => {});
  }
  if (!window.supabase || !CFG.supabaseUrl || /YOUR_/.test(CFG.supabaseUrl + CFG.supabaseKey)) {
    showLogin("in"); $("in-err").textContent = "האפליקציה עוד לא מחוברת לשרת (חסרים פרטי Supabase ב-config.js)."; return;
  }
  sb = window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseKey, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } });
  sb.auth.onAuthStateChange((ev, session) => {
    setTimeout(() => {
      if (ev === "PASSWORD_RECOVERY" || recovering) { recovering = true; showLogin("newpw"); return; }
      if (session && session.user) startApp(session.user);
      else if (ev === "SIGNED_OUT" || ev === "INITIAL_SESSION") { if (!started) { showLogin(urlCoach && ev === "INITIAL_SESSION" ? "up" : "in"); if (urlCoach) loadCoachChoices(); } }
    }, 0);
  });
})();
})();

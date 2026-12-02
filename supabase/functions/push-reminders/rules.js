// FIT&VIBE reminder rules. Pure logic (no network), shared by the server function and the tests.
// At most 3 reminders a day per client; each kind at most once a day; only inside its time window.

export const MAX_PER_DAY = 3;

const r0 = n => Math.round(Number(n) || 0);

export function isShake(meal) {
  if (/שייק/.test(String(meal.name || ""))) return true;
  return (meal.items || []).some(i => i.f === "shake" || i.f === "scoop" || /שייק/.test(String(i.name || "")));
}

// Israel local time pieces for a Date.
export function israelNow(date = new Date()) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jerusalem", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(date).map(p => [p.type, p.value]));
  const hour = Number(parts.hour) % 24, minute = Number(parts.minute);
  return { day: `${parts.year}-${parts.month}-${parts.day}`, hour, minute, h: hour + minute / 60 };
}
export function israelHour(ms) { return israelNow(new Date(ms)).h; }

function burn(w, kg) {
  if (w.kind === "run") return r0((Number(w.km) || 0) * kg);
  if (w.kind === "strength") { const met = Number(w.met) || 3.5; return r0((Number(w.minutes) || 0) * (met - 1) * 3.5 * kg / 200); }
  if (w.kind === "incline") { const v = (Number(w.speed) || 0) * 1000 / 60, g = (Number(w.incline) || 0) / 100; return r0((0.1 * v + 1.8 * v * g) * kg / 1000 * 5 * (Number(w.minutes) || 0)); }
  return 0;
}

export const REMINDER_KINDS = ["morning", "water", "pace", "night"];

// profile: { first_name, full_name, settings }, day: { meals, workouts, water } or null, weightKg, sentKinds: Set of reminder kinds already sent today,
// coachName: the client's coach, so the reminder comes from a person and not from an app.
export function decide({ profile, day, weightKg, now, sentKinds, coachName }) {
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

// Car Journal: phone notifications (Web Push).
//   action "key"  (signed-in user)  -> the public VAPID key; the key pair is created here on first use
//   action "test" (signed-in user)  -> a test notification to the caller's devices
//   action "run"  (daily cron, x-cron-token) -> reminders that are due or overdue, one notification per car
//   action "evening" (evening cron, x-cron-token) -> tickets waiting to be checked: the evening they were added, and 5 and 1 days before the last day to ask for cancellation
import webpush from "npm:web-push@3.6.7";

const APP_URL = "https://adircordoba24-svg.github.io/car-journal/";
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });
function serviceKey(): string {
  const legacy = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (legacy) return legacy;
  try { const keys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}"); return keys.default ?? Object.values(keys)[0] ?? ""; } catch { return ""; }
}
const URL_ = Deno.env.get("SUPABASE_URL")!;
const SK = serviceKey();
const H = { apikey: SK, Authorization: `Bearer ${SK}`, "Content-Type": "application/json" };
const rest = (path: string, init: RequestInit = {}) => fetch(`${URL_}/rest/v1/${path}`, { ...init, headers: { ...H, ...(init.headers || {}) } });

async function config() {
  const r = await rest("push_config?id=eq.1&select=public_key,private_key,cron_token");
  const row = (await r.json())[0];
  if (!row.public_key || !row.private_key) {
    const k = webpush.generateVAPIDKeys();
    await rest("push_config?id=eq.1", { method: "PATCH", body: JSON.stringify({ public_key: k.publicKey, private_key: k.privateKey }) });
    row.public_key = k.publicKey; row.private_key = k.privateKey;
  }
  webpush.setVapidDetails(APP_URL, row.public_key, row.private_key);
  return row;
}
async function userFrom(req: Request) {
  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!token) return null;
  const who = await fetch(`${URL_}/auth/v1/user`, { headers: { Authorization: `Bearer ${token}`, apikey: Deno.env.get("SUPABASE_ANON_KEY") ?? "" } });
  if (!who.ok) return null;
  const u = await who.json().catch(() => null);
  return u && u.id ? u : null;
}
async function sendTo(userId: string, payload: object) {
  const r = await rest(`push_subs?user_id=eq.${userId}&select=endpoint,p256dh,auth`);
  const subs = await r.json();
  let sent = 0;
  for (const s of subs) {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(payload), { TTL: 60 * 60 * 12, urgency: "normal" });
      sent++;
    } catch (e: any) {
      if (e && (e.statusCode === 404 || e.statusCode === 410)) await rest(`push_subs?endpoint=eq.${encodeURIComponent(s.endpoint)}`, { method: "DELETE" });
      else console.error("push failed", e && e.statusCode, e && e.body);
    }
  }
  return sent;
}

/* ---- language: the user's choice is in docs person/prefs; texts for English and Spanish ---- */
type Lang = "he" | "en" | "es";
const TX: Record<Lang, Record<string, string>> = {
  he: { kmOver: "באיחור {} ק״מ", kmLeft: "עוד {} ק״מ", dOver: "באיחור {} ימים", today: "היום", tomorrow: "מחר", dLeft: "עוד {} ימים", reminder: "תזכורת", reminders: "{} תזכורות", app: "יומן הרכב", more: "ועוד {}", car: "הרכב",
    tkOne: "יומן הרכב: לבדוק את הדוח", tkMany: "יומן הרכב: {} דוחות לבדיקה", tk: "הדוח", bad1: "נמצא פגם אפשרי", badN: "נמצאו {} פגמים אפשריים", warn: "יש כמה דברים לבדוק", ok: "נראה תקין, כדאי לאשר", wait: "מחכה לבדיקה", cancelBy: ". בקשה לביטול עד {}", test: "ההתראות פועלות. נזכיר לך כשטיפול, טסט או בדיקה מתקרבים." },
  en: { kmOver: "{} km overdue", kmLeft: "{} km to go", dOver: "{} days overdue", today: "today", tomorrow: "tomorrow", dLeft: "in {} days", reminder: "reminder", reminders: "{} reminders", app: "Car Journal", more: "and {} more", car: "The car",
    tkOne: "Car Journal: check the ticket", tkMany: "Car Journal: {} tickets to check", tk: "The ticket", bad1: "a possible defect was found", badN: "{} possible defects were found", warn: "a few things to check", ok: "looks valid, worth confirming", wait: "waiting to be checked", cancelBy: ". Cancellation request by {}", test: "Notifications are on. We'll remind you when a service, inspection or check is coming up." },
  es: { kmOver: "retraso de {} km", kmLeft: "faltan {} km", dOver: "retraso de {} días", today: "hoy", tomorrow: "mañana", dLeft: "en {} días", reminder: "recordatorio", reminders: "{} recordatorios", app: "Diario del coche", more: "y {} más", car: "El coche",
    tkOne: "Diario del coche: revisa la multa", tkMany: "Diario del coche: {} multas por revisar", tk: "La multa", bad1: "se encontró un posible defecto", badN: "se encontraron {} posibles defectos", warn: "hay algunas cosas que revisar", ok: "parece correcta, conviene confirmarla", wait: "pendiente de revisión", cancelBy: ". Solicitud de anulación hasta el {}", test: "Las notificaciones están activadas. Te avisaremos cuando se acerque un mantenimiento, la ITV o una revisión." },
};
const tx = (l: Lang, k: string, v?: string | number) => TX[l][k].replace("{}", String(v ?? ""));
// reminder titles the app wrote in Hebrew are translated with the app's own dictionary (i18n/en.js, i18n/es.js)
const DICT: Partial<Record<Lang, Record<string, string>>> = {};
async function dict(l: Lang) {
  if (l === "he") return {};
  if (!DICT[l]) {
    try { const t = await (await fetch(APP_URL + `i18n/${l}.js`)).text(); DICT[l] = JSON.parse(t.slice(t.indexOf("{"), t.lastIndexOf("}") + 1)); }
    catch { DICT[l] = {}; }
  }
  return DICT[l]!;
}
const trTitle = (d: Record<string, string>, s: string) => d[String(s || "").trim()] || s;
async function langOf(uid: string): Promise<Lang> {
  const r = await (await rest(`docs?user_id=eq.${uid}&collection=eq.person&id=eq.prefs&select=data`)).json().catch(() => []);
  const l = r && r[0] && r[0].data && r[0].data.lang;
  return l === "en" || l === "es" ? l : "he";
}

/* ---- reminders, same rules as the app ---- */
const num = (v: any) => { const x = typeof v === "number" ? v : parseFloat(String(v ?? "").replace(/[^\d.\-]/g, "")); return isFinite(x) ? x : null; };
const todayIL = () => new Date(Date.now() + 2 * 3600e3).toISOString().slice(0, 10); // Israel date is close enough at 09:30
const addDays = (d: string, k: number) => { const x = new Date(d + "T12:00:00Z"); x.setUTCDate(x.getUTCDate() + Math.round(k)); return x.toISOString().slice(0, 10); };
const daysBetween = (a: string, b: string) => Math.round((Date.parse(b + "T12:00:00Z") - Date.parse(a + "T12:00:00Z")) / 864e5);
const fmtKm = (k: number) => Math.round(k).toLocaleString("en-US");

function dueItems(car: any, recs: any, lang: Lang = "he", d: Record<string, string> = {}) {
  const t = todayIL();
  let odo = num(car.odometer) || 0;
  const pts = [...recs.fuel, ...recs.service].filter((r: any) => num(r.odo) && r.date);
  for (const r of pts) if (num(r.odo)! > odo) odo = num(r.odo)!;
  pts.sort((a: any, b: any) => (a.date < b.date ? -1 : 1));
  const cut = addDays(t, -240), rec = pts.filter((p: any) => p.date >= cut), use = rec.length >= 2 ? rec : pts;
  let kpd = 40;
  if (use.length >= 2) { const d = daysBetween(use[0].date, use[use.length - 1].date); if (d > 0) kpd = Math.max(5, (num(use[use.length - 1].odo)! - num(use[0].odo)!) / d); }
  const out: { key: string; line: string; over: boolean }[] = [];
  for (const r of recs.reminder) {
    let kmLeft: number | null = null, daysLeft: number | null = null;
    if (num(r.intervalKm)) kmLeft = (num(r.lastKm) || 0) + num(r.intervalKm)! - odo;
    if (num(r.intervalDays) && r.lastDate) daysLeft = daysBetween(t, addDays(r.lastDate, num(r.intervalDays)!));
    if (kmLeft === null && daysLeft === null) continue;
    if ((r.snoozeDate && t < r.snoozeDate) || (num(r.snoozeKm) && odo < num(r.snoozeKm)!)) continue; // snoozed by the user
    const over = (kmLeft !== null && kmLeft <= 0) || (daysLeft !== null && daysLeft < 0);
    const isCheck = r.kind === "check";
    const due = over || (daysLeft !== null && daysLeft <= (isCheck ? 0 : 7)) || (!isCheck && kmLeft !== null && kmLeft <= 500);
    if (!due) continue;
    const kmBinding = kmLeft !== null && (daysLeft === null || kmLeft / kpd < daysLeft);
    let when: string;
    if (kmBinding) when = kmLeft! <= 0 ? tx(lang, "kmOver", fmtKm(-kmLeft!)) : tx(lang, "kmLeft", fmtKm(kmLeft!));
    else when = daysLeft! < 0 ? tx(lang, "dOver", -daysLeft!) : daysLeft === 0 ? tx(lang, "today") : daysLeft === 1 ? tx(lang, "tomorrow") : tx(lang, "dLeft", daysLeft!);
    out.push({ key: `${r.carId || "car"}:${r.id}`, line: `${r.title ? trTitle(d, r.title) : tx(lang, "reminder")}: ${when}`, over });
  }
  return out.sort((a, b) => Number(b.over) - Number(a.over));
}

async function runDaily() {
  const subs = await (await rest("push_subs?select=user_id")).json();
  const users = [...new Set(subs.map((s: any) => s.user_id))] as string[];
  const t = todayIL();
  let notified = 0;
  for (const uid of users) {
    const lang = await langOf(uid), d = await dict(lang);
    const docs = await (await rest(`docs?user_id=eq.${uid}&collection=in.(garage,fuel,service,reminder,rental)&select=collection,id,data`)).json();
    const sentRows = await (await rest(`push_sent?user_id=eq.${uid}&select=rem_key,sent_on`)).json();
    const sent = new Map(sentRows.map((r: any) => [r.rem_key, r.sent_on]));
    const cars = docs.filter((d: any) => d.collection === "garage" && !d.data.example);
    // an open temporary car (replacement / rental): its return date and fill-up reminders
    for (const r of docs.filter((d: any) => d.collection === "rental" && d.data.active)) cars.push({ collection: "garage", id: "rent:" + r.id, data: { ...r.data, odometer: r.data.odometer || r.data.startOdo || 0 } });
    // reminders shared by all cars: driver license, refresher course, ticket payments
    const global = docs.filter((d: any) => d.collection === "reminder" && d.data.carId === "*").map((d: any) => ({ id: d.id, ...d.data }));
    if (global.length && cars.length) {
      const items = dueItems(cars[0].data, { fuel: [], service: [], reminder: global }, lang, d)
        .filter((x) => { const last = sent.get(x.key) as string | undefined; return !last || daysBetween(last, t) >= 3; });
      if (items.length) {
        const n = await sendTo(uid, { title: `${tx(lang, "app")}: ${items.length === 1 ? tx(lang, "reminder") : tx(lang, "reminders", items.length)}`, body: items.slice(0, 4).map((x) => x.line).join("\n"), url: APP_URL + "#reminder", tag: "rem-global" });
        if (n) { notified++; await rest("push_sent", { method: "POST", headers: { Prefer: "resolution=merge-duplicates" }, body: JSON.stringify(items.map((x) => ({ user_id: uid, rem_key: x.key, sent_on: t }))) }); }
      }
    }
    for (const c of cars) {
      const mine = (col: string) => docs.filter((d: any) => d.collection === col && (d.data.carId || "car") === c.id).map((d: any) => ({ id: d.id, ...d.data }));
      const items = dueItems(c.data, { fuel: mine("fuel"), service: mine("service"), reminder: mine("reminder") }, lang, d)
        .filter((x) => { const last = sent.get(x.key) as string | undefined; return !last || daysBetween(last, t) >= 3; });
      if (!items.length) continue;
      const name = c.data.nickname || [c.data.make, c.data.model].filter(Boolean).join(" ") || tx(lang, "car");
      const title = `${name}: ${items.length === 1 ? tx(lang, "reminder") : tx(lang, "reminders", items.length)}`;
      const body = items.slice(0, 4).map((x) => x.line).join("\n") + (items.length > 4 ? "\n" + tx(lang, "more", items.length - 4) : "");
      const n = await sendTo(uid, { title, body, url: APP_URL + "#reminder", tag: `rem-${c.id}`, car: c.id });
      if (n) {
        notified++;
        await rest("push_sent", { method: "POST", headers: { Prefer: "resolution=merge-duplicates" }, body: JSON.stringify(items.map((x) => ({ user_id: uid, rem_key: x.key, sent_on: t }))) });
      }
    }
  }
  return { users: users.length, notified };
}

async function runEvening() {
  const subs = await (await rest("push_subs?select=user_id")).json();
  const users = [...new Set(subs.map((s: any) => s.user_id))] as string[];
  const t = todayIL();
  let notified = 0;
  const fmt = (s: string) => { const [y, m, d] = s.split("-"); return `${+d}/${+m}`; };
  for (const uid of users) {
    const lang = await langOf(uid), dd = await dict(lang);
    const tickets = await (await rest(`docs?user_id=eq.${uid}&collection=eq.ticket&select=id,data`)).json();
    const sentRows = await (await rest(`push_sent?user_id=eq.${uid}&rem_key=like.tkeve*&select=rem_key,sent_on`)).json();
    const sent = new Map(sentRows.map((r: any) => [r.rem_key, r.sent_on]));
    const due = tickets.filter((x: any) => {
      const d = x.data || {};
      if (d.status && d.status !== "open") return false;
      if (d.reviewed) return false;
      if (sent.get("tkeve:" + x.id) === t) return false;
      const added = d.createdAt ? new Date(Number(d.createdAt) + 2 * 3600e3).toISOString().slice(0, 10) : "";
      const left = d.cancelBy ? daysBetween(t, d.cancelBy) : null;
      return added === t || left === 5 || left === 1;
    });
    if (!due.length) continue;
    const lines = due.slice(0, 3).map((x: any) => {
      const d = x.data, what = d.description ? trTitle(dd, d.description) : tx(lang, "tk");
      const found = d.checkBad ? (d.checkBad === 1 ? tx(lang, "bad1") : tx(lang, "badN", d.checkBad)) : d.checkWarn ? tx(lang, "warn") : d.checkS === "ok" ? tx(lang, "ok") : tx(lang, "wait");
      return `${what}: ${found}${d.cancelBy ? tx(lang, "cancelBy", fmt(d.cancelBy)) : ""}`;
    });
    const n = await sendTo(uid, { title: due.length === 1 ? tx(lang, "tkOne") : tx(lang, "tkMany", due.length), body: lines.join("\n"), url: APP_URL + "#tickets", tag: "tkcheck" });
    if (n) { notified++; await rest("push_sent", { method: "POST", headers: { Prefer: "resolution=merge-duplicates" }, body: JSON.stringify(due.map((x: any) => ({ user_id: uid, rem_key: "tkeve:" + x.id, sent_on: t }))) }); }
  }
  return { users: users.length, notified };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  const body = await req.json().catch(() => ({}));
  const cfg = await config();
  if (body.action === "run") {
    if (!cfg.cron_token || req.headers.get("x-cron-token") !== cfg.cron_token) return json({ error: "unauthorized" }, 401);
    return json(await runDaily());
  }
  if (body.action === "evening") {
    if (!cfg.cron_token || req.headers.get("x-cron-token") !== cfg.cron_token) return json({ error: "unauthorized" }, 401);
    return json(await runEvening());
  }
  const user = await userFrom(req);
  if (!user) return json({ error: "unauthorized" }, 401);
  if (body.action === "key") return json({ publicKey: cfg.public_key });
  if (body.action === "test") {
    const lang = await langOf(user.id);
    const n = await sendTo(user.id, { title: tx(lang, "app"), body: tx(lang, "test"), url: APP_URL, tag: "test" });
    return json({ sent: n });
  }
  return json({ error: "bad_action" }, 400);
});

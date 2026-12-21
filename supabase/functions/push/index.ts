// Car Journal: phone notifications (Web Push).
//   action "key"  (signed-in user)  -> the public VAPID key; the key pair is created here on first use
//   action "test" (signed-in user)  -> a test notification to the caller's devices
//   action "run"  (daily cron, x-cron-token) -> reminders that are due or overdue, one notification per car
//   action "evening" (evening cron, x-cron-token) -> tickets waiting to be checked: the evening they were added, and 5 and 1 days before the last day to ask for cancellation
//   action "monthly" (cron on the 1st, x-cron-token) -> last month's summary by email (and a short phone notification)
//   action "monthlyTest" (signed-in user) -> the same summary, sent now to the caller only
// The daily run also sends: deadlines (inspection, insurance, driver license) 30 and 7 days before, ticket payment a week
// before, the temporary car's return the day before, odometer not updated for 45 days, fuel economy that dropped,
// and a new recall for the car's model. Cars shared with the user (car_shares) are included.
import webpush from "npm:web-push@3.6.7";
import { decryptValue, importKey, isEncrypted } from "./crypto.ts";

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
    tkOne: "יומן הרכב: לבדוק את הדוח", tkMany: "יומן הרכב: {} דוחות לבדיקה", tk: "הדוח", bad1: "נמצא פגם אפשרי", badN: "נמצאו {} פגמים אפשריים", warn: "יש כמה דברים לבדוק", ok: "נראה תקין, כדאי לאשר", wait: "מחכה לבדיקה", cancelBy: ". בקשה לביטול עד {}", test: "ההתראות פועלות. נזכיר לך כשטיפול, טסט או בדיקה מתקרבים.",
    cmp: " · כדאי להשוות הצעות לפני החידוש", odo: "הקילומטראז׳ לא עודכן {} ימים", eff: "הצריכה ירדה ב־{}%. כדאי לבדוק לחץ אוויר בצמיגים", recall: "ריקול חדש לדגם: {}", recallT: "{}: ריקול חדש", recallDef: "יש לבדוק מול היבואן",
    mSubj: "יומן הרכב: הסיכום של {}", mHi: "הסיכום החודשי שלך", mTotal: "סך ההוצאות", mFuel: "דלק", mCharge: "טעינה", mService: "טיפולים ותיקונים", mOther: "הוצאות אחרות", mKm: "ק״מ שנסעת", mEff: "ק״מ לליטר", mPrev: "בחודש הקודם: {}", mNext: "ב־30 הימים הקרובים", mNone: "לא נרשמו הוצאות בחודש הזה.", mOpen: "פתיחת היומן", mOff: "לא רוצה את המייל הזה? אפשר לכבות אותו ב״החשבון שלי״ ← ״סיכום חודשי במייל״.", mPush: "{}: {} הוצאות. הסיכום המלא נשלח למייל.", mLiters: "{} ליטר", mKwh: "{} קוט״ש" },
  en: { kmOver: "{} km overdue", kmLeft: "{} km to go", dOver: "{} days overdue", today: "today", tomorrow: "tomorrow", dLeft: "in {} days", reminder: "reminder", reminders: "{} reminders", app: "Car Journal", more: "and {} more", car: "The car",
    tkOne: "Car Journal: check the ticket", tkMany: "Car Journal: {} tickets to check", tk: "The ticket", bad1: "a possible defect was found", badN: "{} possible defects were found", warn: "a few things to check", ok: "looks valid, worth confirming", wait: "waiting to be checked", cancelBy: ". Cancellation request by {}", test: "Notifications are on. We'll remind you when a service, inspection or check is coming up.",
    cmp: " · worth comparing offers before it renews", odo: "Odometer not updated for {} days", eff: "Fuel economy dropped {}%. Worth checking the tire pressure", recall: "New recall for the model: {}", recallT: "{}: new recall", recallDef: "check with the importer",
    mSubj: "Car Journal: your {} summary", mHi: "Your monthly summary", mTotal: "Total spent", mFuel: "Fuel", mCharge: "Charging", mService: "Service and repairs", mOther: "Other costs", mKm: "Km driven", mEff: "km per liter", mPrev: "Previous month: {}", mNext: "In the next 30 days", mNone: "No costs were logged this month.", mOpen: "Open the journal", mOff: "Don't want this email? Turn it off in \"My account\" → \"Monthly summary by email\".", mPush: "{}: {} spent. The full summary is in your email.", mLiters: "{} L", mKwh: "{} kWh" },
  es: { kmOver: "retraso de {} km", kmLeft: "faltan {} km", dOver: "retraso de {} días", today: "hoy", tomorrow: "mañana", dLeft: "en {} días", reminder: "recordatorio", reminders: "{} recordatorios", app: "Diario del coche", more: "y {} más", car: "El coche",
    tkOne: "Diario del coche: revisa la multa", tkMany: "Diario del coche: {} multas por revisar", tk: "La multa", bad1: "se encontró un posible defecto", badN: "se encontraron {} posibles defectos", warn: "hay algunas cosas que revisar", ok: "parece correcta, conviene confirmarla", wait: "pendiente de revisión", cancelBy: ". Solicitud de anulación hasta el {}", test: "Las notificaciones están activadas. Te avisaremos cuando se acerque un mantenimiento, la ITV o una revisión.",
    cmp: " · conviene comparar ofertas antes de renovar", odo: "El kilometraje no se actualiza desde hace {} días", eff: "El consumo empeoró un {}%. Conviene revisar la presión de los neumáticos", recall: "Nueva llamada a revisión del modelo: {}", recallT: "{}: nueva llamada a revisión", recallDef: "consulta con el importador",
    mSubj: "Diario del coche: tu resumen de {}", mHi: "Tu resumen mensual", mTotal: "Gasto total", mFuel: "Combustible", mCharge: "Carga", mService: "Mantenimiento y reparaciones", mOther: "Otros gastos", mKm: "Km recorridos", mEff: "km por litro", mPrev: "Mes anterior: {}", mNext: "En los próximos 30 días", mNone: "No se registraron gastos este mes.", mOpen: "Abrir el diario", mOff: "¿No quieres este correo? Desactívalo en «Mi cuenta» → «Resumen mensual por correo».", mPush: "{}: {} de gasto. El resumen completo está en tu correo.", mLiters: "{} L", mKwh: "{} kWh" },
};
const tx = (l: Lang, k: string, ...v: (string | number)[]) => { let i = 0; return TX[l][k].replace(/\{\}/g, () => String(v[i++] ?? "")); };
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
  const out: { key: string; line: string; over: boolean; ins?: boolean; once?: boolean }[] = [];
  for (const r of recs.reminder) {
    let kmLeft: number | null = null, daysLeft: number | null = null;
    if (num(r.intervalKm)) kmLeft = (num(r.lastKm) || 0) + num(r.intervalKm)! - odo;
    if (num(r.intervalDays) && r.lastDate) daysLeft = daysBetween(t, addDays(r.lastDate, num(r.intervalDays)!));
    if (kmLeft === null && daysLeft === null) continue;
    if ((r.snoozeDate && t < r.snoozeDate) || (num(r.snoozeKm) && odo < num(r.snoozeKm)!)) continue; // snoozed by the user
    const over = (kmLeft !== null && kmLeft <= 0) || (daysLeft !== null && daysLeft < 0);
    const isCheck = r.kind === "check";
    let mark = "";
    if (r.kind === "doc" && daysLeft !== null && !over) {
      // deadlines: one notification at each step. A step is a short window, so a missed daily run still sends it.
      const m = docStep(String(r.docKey || ""), String(r.title || ""), daysLeft);
      if (m === null) continue;
      mark = "@" + m;
    } else {
      const due = over || (daysLeft !== null && daysLeft <= (isCheck ? 0 : 7)) || (!isCheck && kmLeft !== null && kmLeft <= 500);
      if (!due) continue;
    }
    const kmBinding = kmLeft !== null && (daysLeft === null || kmLeft / kpd < daysLeft);
    let when: string;
    if (kmBinding) when = kmLeft! <= 0 ? tx(lang, "kmOver", fmtKm(-kmLeft!)) : tx(lang, "kmLeft", fmtKm(kmLeft!));
    else when = daysLeft! < 0 ? tx(lang, "dOver", -daysLeft!) : daysLeft === 0 ? tx(lang, "today") : daysLeft === 1 ? tx(lang, "tomorrow") : tx(lang, "dLeft", daysLeft!);
    const ins = isIns(r);
    out.push({ key: `${r.carId || "car"}:${r.id}${mark}`, line: `${r.title ? trTitle(d, r.title) : tx(lang, "reminder")}: ${when}${ins && !over ? tx(lang, "cmp") : ""}`, over, ins, once: !!mark });
  }
  return out.sort((a, b) => Number(b.over) - Number(a.over));
}
const isIns = (r: any) => String(r.docKey || "").startsWith("ins") || /ביטוח/.test(String(r.title || ""));
// which step of a deadline this is: inspection, insurance and driver license 30, 7 and 1 days before; a ticket payment
// a week and a day before; returning the temporary car the day before
function docStep(key: string, title: string, left: number): number | null {
  const steps: [number, number][] = key.startsWith("tk:") ? [[7, 5], [1, 0]]
    : key === "rent:return" ? [[1, 0]]
    : key === "refresher" ? [[30, 27], [7, 5]]
    : [[30, 27], [7, 5], [1, 0]];
  for (const [hi, lo] of steps) if (left <= hi && left >= lo) return hi;
  return null;
}

/* ---- the car's own signals: odometer, fuel economy, recalls ---- */
function lastOdoDate(car: any, recs: any): string | null {
  const ds = [car.odoUpdatedAt, ...recs.fuel.filter((r: any) => num(r.odo)).map((r: any) => r.date), ...recs.service.filter((r: any) => num(r.odo)).map((r: any) => r.date)].filter(Boolean).sort();
  return ds.length ? ds[ds.length - 1] : null;
}
function effDrop(fuel: any[]) {
  const f = fuel.filter((r) => num(r.odo) && r.kind !== "charge").sort((a, b) => num(a.odo)! - num(b.odo)!);
  const e: { id: string; date: string; km: number; kmpl: number }[] = [];
  let last: any = null, acc = 0;
  for (const r of f) {
    if (!last) { if (r.full) { last = r; acc = 0; } continue; }
    acc += num(r.liters) || 0;
    if (r.full) { const d = num(r.odo)! - num(last.odo)!; if (d > 0 && acc > 0) e.push({ id: r.id, date: r.date, km: d, kmpl: d / acc }); last = r; acc = 0; }
  }
  if (e.length < 4) return null;
  const l = e[e.length - 1];
  if (!l.date || daysBetween(l.date, todayIL()) > 3) return null;
  const prev = e.slice(-6, -1), base = prev.reduce((s, x) => s + x.km, 0) / prev.reduce((s, x) => s + x.km / x.kmpl, 0);
  const pct = Math.round((1 - l.kmpl / base) * 100);
  return pct >= 12 ? { id: l.id, pct } : null;
}
const GOV = "https://data.gov.il/api/3/action/datastore_search";
const MODEL_RECALLS = "2c33523f-87aa-44ec-a736-edbb0a82975e", OPEN_RECALLS = "36bf1404-0be4-49d2-82dc-2f1ead4a8b93";
const normM = (s: string) => String(s || "").toUpperCase().replace(/[^A-Z0-9א-ת]/g, "");
async function gov(resource: string, params: Record<string, string>) {
  const u = new URL(GOV); u.searchParams.set("resource_id", resource);
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  const r = await fetch(u, { headers: { "User-Agent": "car-journal/1.0" } });
  const j = r.ok ? await r.json().catch(() => null) : null;
  return j && j.success ? j.result.records as any[] : [];
}
let encKey: Promise<CryptoKey> | null = null;
async function plainPlate(owner: string, v: any) {
  if (!v || !isEncrypted(v)) return String(v || "");
  const k = Deno.env.get("CJ_ENC_KEY"); if (!k) return "";
  try { return await decryptValue(await (encKey ??= importKey(k)), `${owner}|garage.plate`, v); } catch { return ""; }
}
// recalls for this car: open recalls for the exact vehicle (by plate), and recalls published for the model and build year
const RECALL_CACHE = new Map<string, any[]>();
async function recallsFor(car: any, owner: string) {
  const out: { id: string; desc: string }[] = [];
  const plate = (await plainPlate(owner, car.plate)).replace(/\D/g, "");
  if (plate.length >= 5) for (const r of await gov(OPEN_RECALLS, { filters: JSON.stringify({ MISPAR_RECHEV: Number(plate) }), limit: "20" })) out.push({ id: String(r.RECALL_ID), desc: String(r.TEUR_TAKALA || "") });
  const name = String(car.model || "").trim(), y = Number(car.year) || 0;
  if (name.length >= 2) {
    const ck = normM(name);
    if (!RECALL_CACHE.has(ck)) RECALL_CACHE.set(ck, await gov(MODEL_RECALLS, { q: name, limit: "60" }));
    for (const r of RECALL_CACHE.get(ck)!) {
      const models = String(r.DEGEM || "").split(/[,/]/).map(normM).filter(Boolean);
      if (!models.some((m) => m === ck || (ck.length >= 4 && (m.includes(ck) || ck.includes(m))))) continue;
      const b0 = Number(String(r.BUILD_BEGIN_A || "").slice(0, 4)) || 0, b1 = Number(String(r.BUILD_END_A || "").slice(0, 4)) || 9999;
      if (y && (y < b0 - 1 || y > b1)) continue;
      if (!out.some((x) => x.id === String(r.RECALL_ID))) out.push({ id: String(r.RECALL_ID), desc: String(r.TEUR_TAKALA || "") });
    }
  }
  return out;
}

// cars another user shared with this user: their records live under the owner's account
async function sharedCars(uid: string) {
  const shares = await (await rest(`car_shares?member_id=eq.${uid}&accepted_at=not.is.null&select=id,owner_id,car_id`)).json().catch(() => []);
  const out: { id: string; owner: string; docs: any[] }[] = [];
  for (const sh of Array.isArray(shares) ? shares : []) {
    const rows = await (await rest(`docs?user_id=eq.${sh.owner_id}&collection=in.(garage,fuel,service,reminder)&select=collection,id,data`)).json().catch(() => []);
    const mine = rows.filter((d: any) => (d.collection === "garage" ? d.id : (d.data.carId || "car")) === sh.car_id);
    out.push({ id: "sh:" + sh.id, owner: sh.owner_id, docs: mine });
  }
  return out;
}
const markSent = (uid: string, keys: string[], t: string) => keys.length ? rest("push_sent", { method: "POST", headers: { Prefer: "resolution=merge-duplicates" }, body: JSON.stringify(keys.map((k) => ({ user_id: uid, rem_key: k, sent_on: t }))) }) : Promise.resolve();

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
    const fresh = (x: { key: string; once?: boolean }) => { const last = sent.get(x.key) as string | undefined; return !last || (!x.once && daysBetween(last, t) >= 3); };
    // each car: its id, whose account its records are in, and its records
    type Car = { id: string; owner: string; data: any; recs: any; temp?: boolean };
    const cars: Car[] = [];
    const mine = (col: string, cid: string, rows = docs) => rows.filter((x: any) => x.collection === col && (x.data.carId || "car") === cid).map((x: any) => ({ id: x.id, ...x.data }));
    for (const g of docs.filter((x: any) => x.collection === "garage" && !x.data.example)) cars.push({ id: g.id, owner: uid, data: g.data, recs: { fuel: mine("fuel", g.id), service: mine("service", g.id), reminder: mine("reminder", g.id) } });
    // an open temporary car (replacement / rental): its return date and fill-up reminders
    for (const r of docs.filter((x: any) => x.collection === "rental" && x.data.active)) { const cid = "rent:" + r.id; cars.push({ id: cid, owner: uid, temp: true, data: { ...r.data, odometer: r.data.odometer || r.data.startOdo || 0 }, recs: { fuel: mine("fuel", cid), service: [], reminder: mine("reminder", cid) } }); }
    for (const sh of await sharedCars(uid)) {
      const g = sh.docs.find((x: any) => x.collection === "garage"); if (!g) continue;
      const cid = g.id;
      cars.push({ id: sh.id, owner: sh.owner, data: g.data, recs: { fuel: mine("fuel", cid, sh.docs), service: mine("service", cid, sh.docs), reminder: mine("reminder", cid, sh.docs).map((r: any) => ({ ...r, carId: sh.id })) } });
    }
    // reminders shared by all cars: driver license, refresher course, ticket payments
    const global = docs.filter((x: any) => x.collection === "reminder" && x.data.carId === "*").map((x: any) => ({ id: x.id, ...x.data }));
    if (global.length && cars.length) {
      const items = dueItems(cars[0].data, { fuel: [], service: [], reminder: global }, lang, d).filter(fresh);
      if (items.length) {
        const n = await sendTo(uid, { title: `${tx(lang, "app")}: ${items.length === 1 ? tx(lang, "reminder") : tx(lang, "reminders", items.length)}`, body: items.slice(0, 4).map((x) => x.line).join("\n"), url: APP_URL + "#reminder", tag: "rem-global" });
        if (n) { notified++; await markSent(uid, items.map((x) => x.key), t); }
      }
    }
    for (const c of cars) {
      const items: { key: string; line: string; over: boolean; ins?: boolean; once?: boolean }[] = dueItems(c.data, c.recs, lang, d).filter(fresh);
      if (!c.temp) {
        // odometer not written down for 45 days: once a week
        const lo = lastOdoDate(c.data, c.recs), age = lo ? daysBetween(lo, t) : 0;
        const ok = `${c.id}:odo:${lo}`;
        if (lo && age >= 45) { const last = sent.get(ok) as string | undefined; if (!last || daysBetween(last, t) >= 7) items.push({ key: ok, line: tx(lang, "odo", age), over: false }); }
        // fuel economy dropped on the last full fill-up
        const e = effDrop(c.recs.fuel);
        if (e && !sent.get(`${c.id}:eff:${e.id}`)) items.push({ key: `${c.id}:eff:${e.id}`, line: tx(lang, "eff", e.pct), over: false, once: true });
      }
      if (!items.length) continue;
      const name = c.data.nickname || [c.data.make, c.data.model].filter(Boolean).join(" ") || tx(lang, "car");
      const title = `${name}: ${items.length === 1 ? tx(lang, "reminder") : tx(lang, "reminders", items.length)}`;
      const body = items.slice(0, 4).map((x) => x.line).join("\n") + (items.length > 4 ? "\n" + tx(lang, "more", items.length - 4) : "");
      const url = APP_URL + (items.some((x) => x.ins && !x.over) ? "#ins-compare" : "#reminder");
      const n = await sendTo(uid, { title, body, url: c.owner === uid && !c.id.startsWith("sh:") ? url : APP_URL + "#reminder", tag: `rem-${c.id}`, car: c.id });
      if (n) { notified++; await markSent(uid, items.map((x) => x.key), t); }
    }
    // a new recall for the car: checked every day, sent once. The first check of a car only records what is already known.
    for (const c of cars) {
      if (c.temp || !c.data.model) continue;
      const list = await recallsFor(c.data, c.owner).catch(() => []);
      const init = `${c.id}:recall-init`, seen = new Set(Array.isArray(c.data.recallSeen) ? c.data.recallSeen.map(String) : []);
      const isNew = list.filter((r) => !seen.has(r.id) && !sent.get(`${c.id}:recall:${r.id}`));
      if (!sent.get(init)) { await markSent(uid, [init, ...isNew.map((r) => `${c.id}:recall:${r.id}`)], t); continue; }
      if (!isNew.length) continue;
      const name = c.data.nickname || [c.data.make, c.data.model].filter(Boolean).join(" ") || tx(lang, "car");
      const body = isNew.slice(0, 3).map((r) => tx(lang, "recall", (trTitle(d, r.desc) || tx(lang, "recallDef")).slice(0, 120))).join("\n");
      const n = await sendTo(uid, { title: tx(lang, "recallT", name), body, url: APP_URL + "?recalls=1#home", tag: `recall-${c.id}`, car: c.id });
      if (n) { notified++; await markSent(uid, isNew.map((r) => `${c.id}:recall:${r.id}`), t); }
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

/* ---- monthly summary by email ---- */
const LOCALE: Record<Lang, string> = { he: "he-IL", en: "en-GB", es: "es-ES" };
const escH = (x: any) => String(x ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" } as any)[c]);
const ils = (v: number) => "₪" + Math.round(v).toLocaleString("en-US");
async function emailOf(uid: string) {
  const r = await fetch(`${URL_}/auth/v1/admin/users/${uid}`, { headers: H });
  const u = r.ok ? await r.json().catch(() => null) : null;
  return u && u.email ? String(u.email) : "";
}
// Brevo (free, a verified sender address is enough) or Resend (needs a verified domain). Keys are function secrets.
async function sendMail(to: string, subject: string, html: string) {
  const from = Deno.env.get("MAIL_FROM") ?? "";
  const brevo = Deno.env.get("BREVO_API_KEY"), resend = Deno.env.get("RESEND_API_KEY");
  if (brevo && from) {
    const r = await fetch("https://api.brevo.com/v3/smtp/email", { method: "POST", headers: { "api-key": brevo, "Content-Type": "application/json", accept: "application/json" }, body: JSON.stringify({ sender: { email: from, name: "Car Journal · יומן הרכב" }, to: [{ email: to }], subject, htmlContent: html }) });
    if (!r.ok) console.error("brevo", r.status, (await r.text()).slice(0, 200));
    return r.ok;
  }
  if (resend && from) {
    const r = await fetch("https://api.resend.com/emails", { method: "POST", headers: { Authorization: `Bearer ${resend}`, "Content-Type": "application/json" }, body: JSON.stringify({ from: `Car Journal <${from}>`, to: [to], subject, html }) });
    if (!r.ok) console.error("resend", r.status, (await r.text()).slice(0, 200));
    return r.ok;
  }
  return false;
}
function monthOf(day: string) { return day.slice(0, 7); }
function prevMonth(m: string) { const [y, mo] = m.split("-").map(Number); const d = new Date(Date.UTC(y, mo - 2, 15)); return d.toISOString().slice(0, 7); }
function carMonth(recs: any, expense: any[], m: string) {
  const inM = (r: any) => r.date && monthOf(r.date) === m;
  const fuel = recs.fuel.filter((r: any) => inM(r) && r.kind !== "charge"), ch = recs.fuel.filter((r: any) => inM(r) && r.kind === "charge");
  const o = {
    fuel: fuel.reduce((s: number, r: any) => s + (num(r.total) || 0), 0), liters: fuel.reduce((s: number, r: any) => s + (num(r.liters) || 0), 0),
    charge: ch.reduce((s: number, r: any) => s + (num(r.total) || 0), 0), kwh: ch.reduce((s: number, r: any) => s + (num(r.kwh) || 0), 0),
    service: recs.service.filter(inM).reduce((s: number, r: any) => s + (num(r.cost) || 0), 0),
    other: expense.filter(inM).reduce((s: number, r: any) => s + (num(r.amount) || 0), 0), km: 0, total: 0,
  };
  o.total = o.fuel + o.charge + o.service + o.other;
  const pts = [...recs.fuel, ...recs.service].filter((r: any) => num(r.odo) && r.date);
  const end = Math.max(0, ...pts.filter((r: any) => monthOf(r.date) <= m).map((r: any) => num(r.odo)!));
  const start = Math.max(0, ...pts.filter((r: any) => monthOf(r.date) < m).map((r: any) => num(r.odo)!));
  if (start && end > start) o.km = end - start;
  return o;
}
async function summaryFor(uid: string, m: string) {
  const lang = await langOf(uid), d = await dict(lang);
  const docs = await (await rest(`docs?user_id=eq.${uid}&collection=in.(garage,fuel,service,expense,reminder)&select=collection,id,data`)).json();
  const rows = (col: string, cid: string, src = docs) => src.filter((x: any) => x.collection === col && (x.data.carId || "car") === cid).map((x: any) => ({ id: x.id, ...x.data }));
  const cars = docs.filter((x: any) => x.collection === "garage" && !x.data.example).map((g: any) => ({ id: g.id, data: g.data, src: docs }));
  for (const sh of await sharedCars(uid)) {
    const g = sh.docs.find((x: any) => x.collection === "garage"); if (!g) continue;
    const ex = await (await rest(`docs?user_id=eq.${sh.owner}&collection=eq.expense&select=collection,id,data`)).json().catch(() => []);
    cars.push({ id: g.id, data: g.data, src: [...sh.docs, ...ex] });
  }
  const loc = LOCALE[lang], mName = new Date(m + "-15T12:00:00Z").toLocaleDateString(loc, { month: "long", year: "numeric" });
  const blocks: string[] = []; let all = 0;
  for (const c of cars) {
    const recs = { fuel: rows("fuel", c.id, c.src), service: rows("service", c.id, c.src), reminder: rows("reminder", c.id, c.src) };
    const exp = rows("expense", c.id, c.src);
    const a = carMonth(recs, exp, m), b = carMonth(recs, exp, prevMonth(m));
    all += a.total;
    const name = c.data.nickname || [c.data.make, c.data.model].filter(Boolean).join(" ") || tx(lang, "car");
    const line = (k: string, v: number, extra = "") => v ? `<tr><td style="padding:6px 0;color:#5d6570">${tx(lang, k)}</td><td style="padding:6px 0;text-align:end;font-weight:600">${ils(v)}${extra ? ` <span style="color:#5d6570;font-weight:400">· ${extra}</span>` : ""}</td></tr>` : "";
    const next = dueItems(c.data, { ...recs, reminder: recs.reminder.map((r: any) => r.kind === "doc" ? { ...r } : r) }, lang, d).slice(0, 4);
    const upcoming = recs.reminder.filter((r: any) => r.kind === "doc" && r.lastDate && num(r.intervalDays)).map((r: any) => ({ r, left: daysBetween(todayIL(), addDays(r.lastDate, num(r.intervalDays)!)) })).filter((x: any) => x.left >= 0 && x.left <= 30);
    const nextLines = [...next.map((x) => x.line), ...upcoming.filter((u: any) => !next.some((x) => x.key.includes(u.r.id))).map((u: any) => `${trTitle(d, u.r.title)}: ${tx(lang, "dLeft", u.left)}`)].slice(0, 5);
    blocks.push(`<div style="background:#fff;border:1px solid #e7e9ec;border-radius:14px;padding:18px;margin:0 0 14px">
      <div style="font-size:18px;font-weight:600;margin:0 0 4px">${escH(name)}</div>
      ${a.total ? `<div style="font-size:28px;font-weight:600;margin:4px 0">${ils(a.total)}</div><div style="color:#5d6570;font-size:13px;margin:0 0 10px">${tx(lang, "mPrev", ils(b.total))}</div>
      <table style="width:100%;border-collapse:collapse;font-size:14px">${line("mFuel", a.fuel, a.liters ? tx(lang, "mLiters", Math.round(a.liters)) : "")}${line("mCharge", a.charge, a.kwh ? tx(lang, "mKwh", Math.round(a.kwh)) : "")}${line("mService", a.service)}${line("mOther", a.other)}
      ${a.km ? `<tr><td style="padding:6px 0;color:#5d6570">${tx(lang, "mKm")}</td><td style="padding:6px 0;text-align:end;font-weight:600">${fmtKm(a.km)}${a.liters && a.km ? ` <span style="color:#5d6570;font-weight:400">· ${(a.km / a.liters).toFixed(1)} ${tx(lang, "mEff")}</span>` : ""}</td></tr>` : ""}</table>`
      : `<div style="color:#5d6570;font-size:14px">${tx(lang, "mNone")}</div>`}
      ${nextLines.length ? `<div style="margin-top:12px;font-weight:600;font-size:14px">${tx(lang, "mNext")}</div><ul style="margin:6px 0 0;padding-inline-start:18px;font-size:14px;color:#16191e">${nextLines.map((l) => `<li>${escH(l)}</li>`).join("")}</ul>` : ""}
    </div>`);
  }
  if (!cars.length) return null;
  const dir = lang === "he" ? "rtl" : "ltr";
  const html = `<!doctype html><html lang="${lang}" dir="${dir}"><body style="margin:0;background:#eef0f2;font-family:Arial,Helvetica,sans-serif;color:#16191e">
    <div style="max-width:560px;margin:0 auto;padding:24px 16px" dir="${dir}">
      <div style="font-size:12px;letter-spacing:.16em;color:#7d5f28;font-weight:600">${escH(tx(lang, "app")).toUpperCase()}</div>
      <h1 style="font-family:Georgia,serif;font-weight:400;font-size:30px;margin:4px 0 2px">${tx(lang, "mHi")}</h1>
      <div style="color:#5d6570;margin:0 0 18px">${escH(mName)}${cars.length > 1 ? ` · ${tx(lang, "mTotal")}: ${ils(all)}` : ""}</div>
      ${blocks.join("")}
      <p style="text-align:center;margin:20px 0"><a href="${APP_URL}#expense" style="background:#7d5f28;color:#fff;text-decoration:none;padding:12px 22px;border-radius:10px;display:inline-block">${tx(lang, "mOpen")}</a></p>
      <p style="color:#5d6570;font-size:12px;text-align:center">${escH(tx(lang, "mOff"))}</p>
    </div></body></html>`;
  return { lang, subject: tx(lang, "mSubj", mName), html, total: all, mName };
}
async function runMonthly(only?: string) {
  const m = prevMonth(monthOf(todayIL()));
  let users: string[];
  if (only) users = [only];
  else {
    const g = await (await rest("docs?collection=eq.garage&select=user_id,data")).json();
    const sh = await (await rest("car_shares?accepted_at=not.is.null&select=member_id")).json().catch(() => []);
    users = [...new Set([...g.filter((x: any) => !x.data.example).map((x: any) => x.user_id), ...(Array.isArray(sh) ? sh.map((x: any) => x.member_id) : [])])] as string[];
  }
  let mailed = 0, pushed = 0;
  for (const uid of users) {
    const key = "monthly:" + m;
    if (!only) {
      const p = await (await rest(`docs?user_id=eq.${uid}&collection=eq.person&id=eq.prefs&select=data`)).json().catch(() => []);
      if (p && p[0] && p[0].data && p[0].data.monthlyEmail === false) continue;
      const done = await (await rest(`push_sent?user_id=eq.${uid}&rem_key=eq.${encodeURIComponent(key)}&select=rem_key`)).json().catch(() => []);
      if (done && done.length) continue;
    }
    const s = await summaryFor(uid, m); if (!s) continue;
    const to = await emailOf(uid);
    const ok = to ? await sendMail(to, s.subject, s.html) : false;
    if (ok) mailed++;
    if (!only && s.total) { const n = await sendTo(uid, { title: tx(s.lang, "app"), body: tx(s.lang, "mPush", s.mName, ils(s.total)), url: APP_URL + "#expense", tag: "monthly" }); if (n) pushed++; }
    if (!only) await markSent(uid, [key], todayIL());
  }
  return { month: m, users: users.length, mailed, pushed, mail: !!((Deno.env.get("BREVO_API_KEY") || Deno.env.get("RESEND_API_KEY")) && Deno.env.get("MAIL_FROM")) };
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
  if (body.action === "monthly") {
    if (!cfg.cron_token || req.headers.get("x-cron-token") !== cfg.cron_token) return json({ error: "unauthorized" }, 401);
    return json(await runMonthly());
  }
  if (body.action === "evening") {
    if (!cfg.cron_token || req.headers.get("x-cron-token") !== cfg.cron_token) return json({ error: "unauthorized" }, 401);
    return json(await runEvening());
  }
  const user = await userFrom(req);
  if (!user) return json({ error: "unauthorized" }, 401);
  if (body.action === "key") return json({ publicKey: cfg.public_key });
  if (body.action === "monthlyTest") {
    // at most 3 test emails a day
    const t = todayIL(), k = (i: number) => `mtest:${t}:${i}`;
    const used = await (await rest(`push_sent?user_id=eq.${user.id}&rem_key=like.mtest:${t}*&select=rem_key`)).json().catch(() => []);
    if (Array.isArray(used) && used.length >= 3) return json({ error: "too_many" }, 429);
    const r = await runMonthly(user.id);
    await markSent(user.id, [k((used || []).length)], t);
    return json(r);
  }
  if (body.action === "test") {
    const lang = await langOf(user.id);
    const n = await sendTo(user.id, { title: tx(lang, "app"), body: tx(lang, "test"), url: APP_URL, tag: "test" });
    return json({ sent: n });
  }
  return json({ error: "bad_action" }, 400);
});

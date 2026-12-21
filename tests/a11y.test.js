// Accessibility check (WCAG 2.0/2.1 A and AA rules, with axe-core) on the main screens and the legal pages.
// Israeli law (IS 5568) requires WCAG 2.0 AA. Fails on any "serious" or "critical" issue.
// Run:  python3 build.py && python3 tests/build-test-page.py && node tests/a11y.test.js
const { chromium, devices } = require("playwright");
const path = require("path");
const AXE = require.resolve("axe-core/axe.min.js");
const APP = "file://" + path.resolve(__dirname, "app.html");
const ROOT = "file://" + path.resolve(__dirname, "..");
// CJ_LANG=en or es: the app screens in that language (the legal pages are Hebrew only)
const LANG = process.env.CJ_LANG || "";
const PAGES = [
  ["home", APP + "#q", async () => {}],
  ["fuel", APP + "#q", async (p) => p.click('[data-nav="fuel"]')],
  ["service", APP + "#q", async (p) => p.click('[data-nav="service"]')],
  ["expense", APP + "#q", async (p) => p.click('[data-nav="expense"]')],
  ["reminder", APP + "#q", async (p) => p.click('[data-nav="reminder"]')],
  ["agents", APP + "#q", async (p) => p.click('[data-nav="agents"]')],
  ["cars-sheet", APP + "#q", async (p) => p.click("#carBtn")],
  ["rental-form", APP + "#q", async (p) => { await p.click("#carBtn"); await p.waitForTimeout(300); await p.click("[data-act=rentNew]"); }],
  ["valuation", APP + "#q", async (p) => { await p.click("#carBtn"); await p.waitForTimeout(300); await p.click("[data-act=valuation]"); await p.waitForTimeout(800); }],
  ["login", APP, async () => {}],
  ["privacy", ROOT + "/privacy.html", async () => {}],
  ["terms", ROOT + "/terms.html", async () => {}],
  ["accessibility", ROOT + "/accessibility.html", async () => {}],
  ["privacy-en", ROOT + "/privacy.en.html", async () => {}],
  ["terms-es", ROOT + "/terms.es.html", async () => {}],
  ["accessibility-en", ROOT + "/accessibility.en.html", async () => {}],
];
(async () => {
  const browser = await chromium.launch();
  let bad = 0;
  for (const scheme of ["dark", "light"]) for (const [name, url, act] of PAGES) {
    const ctx = await browser.newContext({ ...devices["iPhone 13"], deviceScaleFactor: 1, colorScheme: scheme, reducedMotion: "reduce" });
    if (LANG && !url.startsWith(APP)) { await ctx.close(); continue; }
    const p = await ctx.newPage();
    if (LANG) await p.addInitScript(`try{localStorage.setItem("cj-lang","${LANG}")}catch(e){}`);
    await p.goto(url); await p.waitForTimeout(url.startsWith(APP) ? 4300 : 300);
    await p.evaluate(() => { const s = document.getElementById("splash"); if (s) s.remove(); });
    try { await act(p); } catch (e) { console.log(`  ✗ ${name} (${scheme}): could not open`); bad++; await ctx.close(); continue; }
    await p.waitForTimeout(500);
    await p.addScriptTag({ path: AXE });
    const res = await p.evaluate(async () => {
      const r = await window.axe.run(document, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] }, resultTypes: ["violations"] });
      return r.violations.map((v) => ({ id: v.id, impact: v.impact, help: v.help, n: v.nodes.length, where: v.nodes.slice(0, 3).map((x) => x.target.join(" ")) }));
    });
    const serious = res.filter((v) => v.impact === "serious" || v.impact === "critical");
    if (serious.length) { bad++; console.log(`  ✗ ${name} (${scheme})`); serious.forEach((v) => console.log(`      ${v.impact} ${v.id}: ${v.help} ×${v.n}  ${v.where.join(" | ")}`)); }
    else console.log(`  ✓ ${name} (${scheme})${res.length ? `  (${res.length} minor)` : ""}`);
    await ctx.close();
  }
  await browser.close();
  console.log(bad ? `\n${bad} screens with accessibility problems` : "\nall screens pass");
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

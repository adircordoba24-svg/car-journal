"""Builds tests/app.html and tests/admin.html: the real app pages, with the backend swapped for tests/mock-supabase.js."""
import pathlib, re
root = pathlib.Path(__file__).resolve().parent.parent
tests = root / "tests"
CFG = '<script>window.CJ_CONFIG={url:"https://example.supabase.co",anonKey:"y"}</script>'

def rewrite(html):
    html = html.replace('<script src="vendor/supabase.js"></script>', '<script src="mock-supabase.js"></script>')
    html = html.replace('<script src="config.js"></script>', CFG)
    # everything else is loaded from the repo root
    html = re.sub(r'(src|href)="(?!https?:|mock-supabase|#|data:)([^"]+)"', lambda m: f'{m.group(1)}="../{m.group(2)}"', html)
    return html

app = rewrite((root / "index.html").read_text())
# the test browser runs in English; the app's own language is Hebrew unless a test picks another (CJ_LANG)
app = app.replace('<script src="../i18n/core.js', '<script>try{if(!localStorage.getItem("cj-lang"))localStorage.setItem("cj-lang","he")}catch(e){}</script>\n<script src="../i18n/core.js', 1)
app = app.replace('navigator.serviceWorker.register("../sw.js")', 'void 0')
(tests / "app.html").write_text(app)
(tests / "admin.html").write_text(rewrite((root / "admin.html").read_text()))
# scripts the app loads later (pdf.js, Excel) are fetched relative to the page
for d in ("vendor", "icons", "i18n"):
    link = tests / d
    if not link.exists():
        link.symlink_to("../" + d)
print("built tests/app.html and tests/admin.html")

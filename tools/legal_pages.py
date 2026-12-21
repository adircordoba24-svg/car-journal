"""Builds the English and Spanish legal pages (privacy, terms, accessibility) from the texts in tools/legal/*.html,
with the same look as the Hebrew pages, and adds the language links and the redirect to every page.
The Hebrew pages are the binding version. Run: python3 tools/legal_pages.py (build.py runs it too)."""
import pathlib, re

root = pathlib.Path(__file__).resolve().parent.parent
PAGES = ["privacy", "terms", "accessibility"]
NAMES = {"he": "עברית", "en": "English", "es": "Español"}
BACK = {"en": "← Back to Car Journal", "es": "← Volver al Diario del coche"}
NOTE = {"en": "This is a translation for convenience. If it differs from the Hebrew version, the Hebrew version applies.",
        "es": "Esta es una traducción para tu comodidad. Si difiere de la versión en hebreo, prevalece la versión en hebreo."}


def links(page, cur):
    href = {"he": f"{page}.html?lang=he", "en": f"{page}.en.html", "es": f"{page}.es.html"}
    a = [f'<a href="{href[l]}" lang="{l}"{" aria-current=\"page\"" if l == cur else ""}>{NAMES[l]}</a>' for l in ("he", "en", "es")]
    return '<!--langs--><nav class="langs" aria-label="Language">' + " · ".join(a) + "</nav><!--/langs-->"


# a visitor who chose English or Spanish in the app gets that version (unless they picked Hebrew here)
REDIRECT = ("<!--redir--><script>try{var l=localStorage.getItem('cj-lang');if((l==='en'||l==='es')&&!/[?&]lang=he/.test(location.search))"
            "location.replace(location.pathname.replace(/\\.html$/,'.'+l+'.html')+location.hash);}catch(e){}</script><!--/redir-->")
LANG_CSS = ".langs{max-width:720px;margin:0 auto 12px;font-size:14px;color:var(--muted)}.langs a{color:var(--accent)}.langs a[aria-current]{color:var(--fg);font-weight:600;text-decoration:none}"


def main():
    for page in PAGES:
        he_p = root / f"{page}.html"
        he = he_p.read_text()
        # Hebrew page: language links and redirect (idempotent)
        he = re.sub(r"<!--redir-->.*?<!--/redir-->\n?", "", he, flags=re.S)
        he = re.sub(r"<!--langs-->.*?<!--/langs-->\n?", "", he, flags=re.S)
        he = he.replace("<head>\n", "<head>\n" + REDIRECT + "\n", 1)
        if LANG_CSS not in he:
            he = he.replace("</style>", LANG_CSS + "\n</style>", 1)
        he = he.replace('<div class="wrap"><a class="back"', links(page, "he") + '\n<div class="wrap"><a class="back"', 1)
        he_p.write_text(he)
        head = he[: he.index("</head>")]
        head = re.sub(r"<!--redir-->.*?<!--/redir-->\n?", "", head, flags=re.S)
        for lang in ("en", "es"):
            src = (root / "tools" / "legal" / f"{page}.{lang}.html").read_text()
            title = re.search(r"<h1>(.*?)</h1>", src).group(1)
            desc = re.search(r"<!--desc:(.*?)-->", src).group(1).strip()
            src = re.sub(r"<!--desc:.*?-->\n?", "", src)
            h = head.replace('<html lang="he" dir="rtl">', f'<html lang="{lang}" dir="ltr">', 1)
            h = re.sub(r"<title>.*?</title>", f"<title>{title} · {'Car Journal' if lang == 'en' else 'Diario del coche'}</title>", h, count=1)
            h = re.sub(r'<meta name="description" content=".*?">', f'<meta name="description" content="{desc}">', h, count=1)
            body = (f"</head>\n<body>\n{links(page, lang)}\n<div class=\"wrap\"><a class=\"back\" href=\"./\">{BACK[lang]}</a></div>\n<main>\n"
                    f"<header><img src=\"icons/emblem.png\" alt=\"\"><h1>{title}</h1></header>\n"
                    + re.sub(r"<h1>.*?</h1>\n?", "", src, count=1).strip() + f"\n<p class=\"meta\">{NOTE[lang]}</p>\n</main>\n</body>\n</html>\n")
            (root / f"{page}.{lang}.html").write_text(h + body)


if __name__ == "__main__":
    main()

"""Lists Hebrew UI texts that have no English or Spanish translation yet.

Run:  python3 tools/i18n_check.py          (prints what is missing, exits 1 if anything is)
      python3 tools/i18n_check.py --json   (the missing texts as JSON, ready to translate)

It reads the string and template literals in src/js/*.js, src/markup.html and supabase-shim.js,
splits them on HTML tags the way they reach the page, writes numbers and ${...} as {},
and skips the prompts sent to Claude (they stay in Hebrew; the model is told to answer in the user's language).
Add translations to src/i18n/en.json and src/i18n/es.json (key = the Hebrew text with {}), then run python3 build.py.
"""
import json, pathlib, re, sys
HEB = re.compile(r"[\u0590-\u05FF]")
root = pathlib.Path(__file__).resolve().parent.parent

def literals(src):
    # yields (kind, raw) for '..', "..", `..` (template literals, with nesting of ${ `..` })
    i=0;n=len(src);out=[]
    def read_template(i):
        # src[i]=='`'; returns (end_index, parts list of strings with ${} replaced by \x00)
        j=i+1;buf=[];
        while j<n:
            c=src[j]
            if c=='\\': buf.append(src[j:j+2]);j+=2;continue
            if c=='`': return j+1,''.join(buf)
            if c=='$' and j+1<n and src[j+1]=='{':
                # skip expression, but collect nested literals
                depth=1;k=j+2
                while k<n and depth:
                    ch=src[k]
                    if ch in '\'"':
                        e=skip_str(k);out.append((k,src[k+1:e-1]));k=e;continue
                    if ch=='`':
                        e,inner=read_template(k);out.append((k,inner));k=e;continue
                    if ch=='{':depth+=1
                    elif ch=='}':depth-=1
                    k+=1
                buf.append('\x00');j=k;continue
            buf.append(c);j+=1
        return j,''.join(buf)
    def skip_str(k):
        q=src[k];j=k+1
        while j<n and src[j]!=q:
            if src[j]=='\\':j+=1
            if src[j]=='\n':break
            j+=1
        return j+1
    while i<n:
        c=src[i]
        if c=='/' and i+1<n and src[i+1]=='/':
            e=src.find('\n',i);i=n if e<0 else e;continue
        if c=='/' and i+1<n and src[i+1]=='*':
            e=src.find('*/',i+2);i=n if e<0 else e+2;continue
        if c in '\'"':
            e=skip_str(i);out.append((i,src[i+1:e-1]));i=e;continue
        if c=='`':
            e,t=read_template(i);out.append((i,t));i=e;continue
        if c=='/' :
            # regex literal heuristic: previous non-space char is one of ( , = : [ ! & | ? { } ; or start
            p=i-1
            while p>=0 and src[p] in ' \t':p-=1
            if p<0 or src[p] in '(,=:[!&|?{};+\n':
                j=i+1;cls=False
                while j<n:
                    ch=src[j]
                    if ch=='\\':j+=2;continue
                    if ch=='[':cls=True
                    elif ch==']':cls=False
                    elif ch=='/' and not cls:break
                    elif ch=='\n':break
                    j+=1
                i=j+1;continue
        i+=1
    return out

def prompt_lines(text):
    """Line numbers that belong to prompts for Claude."""
    L = text.split("\n"); R = set(); i = 0
    while i < len(L):
        l = L[i]
        if re.search(r"(function \w*(Prompt|Sys|prompt)\w*\s*\(|const \w*(Prompt|PROMPT|Sys)\w*\s*=|\w+Prompt\s*=\s*\()", l):
            j = i
            while j < len(L):
                R.add(j + 1)
                if j > i and (L[j].startswith("}") or L[j].rstrip().endswith("`;") or L[j].rstrip().endswith("`;}")): break
                j += 1
            i = j
        if re.search(r"sample(\.json)?\(\s*`|const prompt\s*=|system:\s*`", l):
            j = i
            while j < len(L):
                R.add(j + 1)
                if re.search(r"`\s*[,)]", L[j]) and (j > i or L[j].count("`") >= 2): break
                j += 1
        i += 1
    return R

def ui_texts():
    files = sorted((root / "src/js").glob("*.js")) + [root / "src/markup.html", root / "supabase-shim.js"]
    keys = {}
    for f in files:
        s = f.read_text()
        P = set() if f.suffix == ".html" else prompt_lines(s)
        lits = [(0, s)] if f.suffix == ".html" else literals(s)
        for pos, lit in lits:
            line = s.count("\n", 0, pos) + 1
            if not HEB.search(lit): continue
            lit = lit.replace("\\n", "\n").replace("\\'", "'").replace('\\"', '"')
            attrs = re.findall(r'(?:placeholder|aria-label|title|alt)="([^"]*)"', lit)
            text = re.sub(r"<[^>]*>", "\x01", lit)
            for seg in text.split("\x01") + attrs:
                for part in seg.split("\n"):
                    if not HEB.search(part): continue
                    part = re.sub(r"\s+", " ", part).strip().replace("\x00", "{}")
                    part = re.sub(r"(?<![\w{])[-+]?₪?\d[\d,.]*%?(?![\w}])", "{}", part)
                    if not HEB.search(part): continue
                    promptish = line in P and (len(part) > 60 or "JSON" in part or re.search(r"[a-zA-Z]{3,}\s*(=|:)", part) or part.startswith("- "))
                    if promptish: continue
                    keys.setdefault(part, []).append(f"{f.name}:{line}")
    return keys

if __name__ == "__main__":
    keys = ui_texts()
    skip = {l.strip() for l in (root / "src/i18n/not-ui.txt").read_text().splitlines() if l.strip() and not l.startswith("#")}
    missing = {}
    for lang in ("en", "es"):
        d = json.loads((root / "src/i18n" / f"{lang}.json").read_text())
        for k, where in keys.items():
            if len(re.sub(r"[^\u0590-\u05FF]", "", k)) < 2 or k in skip: continue  # single letters used in code, prompt parts
            if k not in d and k.strip() not in d: missing.setdefault(k, {"where": where[0], "langs": []})["langs"].append(lang)
    if "--json" in sys.argv:
        print(json.dumps(missing, ensure_ascii=False, indent=1))
    else:
        for k, v in missing.items(): print(f"{v['where']:<34} {'/'.join(v['langs']):<6} {k}")
        print(f"\n{len(keys)} Hebrew UI texts, {len(missing)} without a translation.")
    sys.exit(1 if missing else 0)

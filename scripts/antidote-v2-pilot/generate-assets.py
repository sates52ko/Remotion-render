"""
generate-assets.py - Antidote 2.0 Pilot (2026-11-24): bespoke Flux 16:9 illustrations + contact sheet.
Reads scripts/antidote-v2-pilot/prompts.json. NVIDIA_API_KEY read in place from main checkout .env
(never copied, never printed). Cache: unchanged prompt hash is never regenerated.
  python scripts/antidote-v2-pilot/generate-assets.py [--sheet=<png>] [--only=s1_fast_grin,s2_warm_chat] [--retry-failed]

2026-11-30 (american-psycho audit, gate-noise-assets):
- NO-TEXT SUFFIX (v1) is back for NEW records only. f1e3b324 emptied it because ", no text, no letters, no signature,
  no watermark" drew false-positive CONTENT_FILTERED (docs/ANTIDOTE-10X-MASTER-BRIEF.md section 4). So the suffix is
  NOT part of the cache key (sha = the prompt WITHOUT it, byte-identical to every record written before), a cached
  image is never regenerated because of it, and a refusal of a suffixed prompt is first retried WITHOUT the suffix.
  It fits inside the 800-char guard by trimming artLock's trailing clauses first (never the subject); no room -> no
  suffix. prompts JSON "noTextSuffix": false turns it off for a book.
- CONTENT_FILTERED: never an identical resend. Chain: suffix dropped -> the shared Vox soften table (_SOFTEN, read
  from scripts/gen-vox-images.py as data via ast: one table, not a copy) -> the smaller size. An unchanged prompt that
  was filtered is not retried on later runs unless --retry-failed (the author re-words it, as in Vox).
- A record is never replaced: the previous one goes to rec["history"]; every run appends to rep["runs"].
- Every success goes through write_image() (cutout.py included, also after a retry).
- Exit 2 when a declared asset is still missing (rep["missing"]); antidote-10x-assets.js names them and their scenes.
Test hooks (no network): FLUX_MOCK=1 (a prompt containing MOCKFILTER is refused; MOCKSUFFIXFILTER is refused only
while the no-text suffix is on), CUTOUT_PY=<script> stands in for cutout.py, NO_SLEEP=1.
"""
import os, sys, json, time, base64, hashlib, subprocess, re, ast, io

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))
args = dict(a[2:].split("=", 1) for a in sys.argv[1:] if a.startswith("--") and "=" in a)
FLAGS = set(a[2:] for a in sys.argv[1:] if a.startswith("--") and "=" not in a)
ONLY = set(args["only"].split(",")) if args.get("only") else None
RETRY_FAILED = "retry-failed" in FLAGS
MOCK = os.environ.get("FLUX_MOCK") == "1"
NO_SLEEP = MOCK or os.environ.get("NO_SLEEP") == "1"

URL = "https://ai.api.nvidia.com/v1/genai/black-forest-labs/flux.2-klein-4b"
NO_TEXT = ", no text, no letters, no writing, no typography, no watermark"
NO_TEXT_VERSION = 1
PROMPT_LIMIT = 800
CUTOUT_TAIL = ", isolated single subject centered with generous margin on pure flat solid white #FFFFFF seamless background, crisp ink outer contour, no cast shadow"
SIZES = [(1344, 768), (1024, 576)]


def load_soften():
    """The Vox soften table (scripts/gen-vox-images.py _SOFTEN), read as data: one table for both engines."""
    src_path = os.path.join(ROOT, "scripts", "gen-vox-images.py")
    try:
        tree = ast.parse(open(src_path, encoding="utf-8").read())
    except Exception as e:
        print(f"  [soften] cannot read {src_path}: {e} -- softening off")
        return []
    for node in tree.body:
        if isinstance(node, ast.Assign) and any(isinstance(t, ast.Name) and t.id == "_SOFTEN" for t in node.targets):
            return ast.literal_eval(node.value)
    print("  [soften] _SOFTEN not found in gen-vox-images.py -- softening off")
    return []


SOFTEN = load_soften()


def soften_prompt(prompt):
    out = prompt
    for pat, repl in SOFTEN:
        out = re.sub(pat, repl, out, flags=re.IGNORECASE)
    return re.sub(r"\s{2,}", " ", out).strip()


def subject_of(P, s, quiet=False):
    p = s["prompt"]
    for k, v in (P.get("characters") or {}).items():
        p = p.replace("{" + k + "}", v)
    for bad, good in (P.get("filterBlacklist") or {}).items():
        if bad.lower() in p.lower():
            p = re.sub(re.escape(bad), good, p, flags=re.IGNORECASE)
            if not quiet:
                print(f"  [blacklist] {bad!r} -> {good!r}")
    return p


def is_cutout_scene(s):
    """ONE definition of "this job is a cutout" -- assemble() (prompt length / cache key) and the job list / write_image()
    (alpha cut) must agree, or a mode:"cutout" job is cut but budgeted and hashed as a plain picture."""
    return bool(s.get("cutout") or s.get("mode") == "cutout")


def assemble(subject, art_lock, s):
    out = subject + ". " + art_lock
    if is_cutout_scene(s):
        out += CUTOUT_TAIL
    return out


def full_prompt(P, s, quiet=False):
    """The cache-key prompt: subject + artLock (+ cutout tail). Byte-identical to the prompt sent before 2026-11-30
    (NO_TEXT was ""), so every existing assets.report.json sha still matches and no cached image is regenerated."""
    out = assemble(subject_of(P, s, quiet), P["artLock"], s)
    if len(out) > PROMPT_LIMIT:
        raise SystemExit(f"prompt too long ({len(out)} > {PROMPT_LIMIT}): {s.get('id')}")
    return out


def prompt_sha(prompt):
    return hashlib.sha256(prompt.encode()).hexdigest()[:16]


def with_no_text(P, s):
    """(prompt to send, suffixVersion or 0, note). Trims artLock's trailing clauses (never the subject) to fit."""
    base = full_prompt(P, s, quiet=True)
    if P.get("noTextSuffix") is False:
        return base, 0, "noTextSuffix off"
    if len(base) + len(NO_TEXT) <= PROMPT_LIMIT:
        return base + NO_TEXT, NO_TEXT_VERSION, None
    subject = subject_of(P, s, quiet=True)
    # Phase 6A (P0): drop only MIDDLE clauses -- clause 0 (the medium) and the trailing "... color palette" phrase
    # (BookVisualDNA; it holds commas) are never removed. It used to pop() from the end, so the palette went first.
    clauses, palette = split_art_lock(P["artLock"])
    tail = [palette] if palette else []
    while len(clauses) > 1:
        clauses.pop(-2 if len(clauses) > 2 else -1)  # never index 0
        trimmed = assemble(subject, ", ".join(clauses + tail).strip(), s) + NO_TEXT
        if len(trimmed) <= PROMPT_LIMIT:
            return trimmed, NO_TEXT_VERSION, f"artLock trimmed to {len(clauses)} clause(s) + palette for the no-text suffix"
    return base, 0, "no room for the no-text suffix within 800 chars"


def split_art_lock(raw):
    """(clauses, palette): the trailing "X, Y and Z color palette" phrase stays one unit; clause 0 = the medium."""
    s = str(raw or "").strip()
    m = re.search(r",\s*([^,]+,\s*[^,]+?\s+and\s+[^,]+?\s+colou?r palette)\s*$", s, re.I) or re.search(r",\s*([^,]+?\s+colou?r palette)\s*$", s, re.I)
    palette = m.group(1).strip() if m else ""
    body = s[: m.start()] if m else s
    return [c.strip() for c in body.split(",") if c.strip()], palette


def filter_chain(base, sent, size_used):
    """What to try after a CONTENT_FILTERED refusal of `sent` at `size_used` -- never the same (prompt, size) twice."""
    chain = []
    if sent != base:
        chain.append((base, size_used, "no-text-suffix-dropped"))
    soft = soften_prompt(base)
    if soft != base:
        chain.append((soft, size_used, "softened"))
    last = soft if soft != base else base
    for size in SIZES:
        if size != size_used:
            chain.append((last, size, "smaller-size"))
            break
    return chain


def _mock_png():
    from PIL import Image
    b = io.BytesIO()
    Image.new("RGB", (16, 9), (240, 236, 228)).save(b, "PNG")
    return b.getvalue()


KEY = None


def call(prompt, w, h):
    if MOCK:
        if "MOCKFILTER" in prompt or ("MOCKSUFFIXFILTER" in prompt and NO_TEXT in prompt):
            return None, 0.0, "CONTENT_FILTERED"
        if "MOCKTIMEOUT" in prompt:
            return None, 0.0, "NETWORK: ReadTimeout"
        return _mock_png(), 0.0, "ok"
    import requests
    t0 = time.time()
    try:
        r = requests.post(
            URL,
            headers={"Authorization": f"Bearer {KEY}", "Accept": "application/json"},
            json={"prompt": prompt, "width": w, "height": h, "steps": 4},
            timeout=180,
        )
    except requests.exceptions.RequestException as e:
        # 2026-12-04 foundation: one ReadTimeout killed make-book step 1.45 twice (141 and 173 of 228). Per image now.
        return None, time.time() - t0, f"NETWORK: {type(e).__name__}"
    dt = time.time() - t0
    if r.status_code in (502, 503, 504):
        return None, dt, f"NETWORK: HTTP {r.status_code}"
    if r.status_code == 200:
        a = (r.json().get("artifacts") or [{}])[0]
        if a.get("base64"):
            return base64.b64decode(a["base64"]), dt, "ok"
        return None, dt, a.get("finishReason") or "empty"
    return None, dt, f"HTTP {r.status_code}: {r.text[:160]}"


def pause(sec):
    if not NO_SLEEP:
        time.sleep(sec)


def write_image(OUT, jid, data, is_cutout, rec):
    """The ONE place a generated image reaches disk (a cutout asset always goes through cutout.py)."""
    out = os.path.join(OUT, f"{jid}.png")
    if is_cutout:
        raw_out = os.path.join(OUT, f"{jid}.raw.png")
        with open(raw_out, "wb") as f:
            f.write(data)
        cut = os.environ.get("CUTOUT_PY") or os.path.join(HERE, "cutout.py")
        subprocess.check_call([sys.executable, cut, raw_out, out])
        rec["cutout"] = True
    else:
        with open(out, "wb") as f:
            f.write(data)
    return out


def generate_one(OUT, jid, base, sent, is_cutout, rec, counter):
    """Runs the attempt chain for one image; returns True when an image was written."""
    tried = set()

    def attempt(prompt, size, variant):
        if (prompt, size) in tried:
            return None, "skipped-identical"
        tried.add((prompt, size))
        w, h = size
        data, dt, why = call(prompt, w, h)
        counter["calls"] += 1
        a = {"size": f"{w}x{h}", "seconds": round(dt, 1), "result": why, "variant": variant}
        if prompt != base:
            a["promptSha"] = prompt_sha(prompt)
        rec["attempts"].append(a)
        print(f"[{jid}] {w}x{h} {variant} {why} {dt:.1f}s", flush=True)
        if data:
            write_image(OUT, jid, data, is_cutout, rec)
            rec["size"] = f"{w}x{h}"
            rec["outcome"] = "ok"
            rec["sentPrompt"] = prompt
            if variant == "softened":
                rec["softenedPrompt"] = prompt
        return data, why

    data, why = attempt(sent, SIZES[0], "no-text-suffix" if sent != base else "base")
    if data:
        return True
    # a network failure says nothing about the prompt: retry the SAME request (not the filter chain), then give up as "network"
    net = 0
    while str(why).startswith("NETWORK") and net < 2:
        net += 1
        pause(10 * net)
        tried.discard((sent, SIZES[0]))
        data, why = attempt(sent, SIZES[0], f"network-retry-{net}")
        if data:
            return True
    if str(why).startswith("NETWORK"):
        rec["outcome"] = "network"
        rec["lastError"] = why
        return False
    if why == "CONTENT_FILTERED":
        rec["filtered"] = True
        chain = filter_chain(base, sent, SIZES[0])
    else:
        chain = [(sent, s, "smaller-size") for s in SIZES[1:]]
    for prompt, size, variant in chain:
        pause(3)
        data, why = attempt(prompt, size, variant)
        if data:
            return True
        if variant == "softened":
            rec["softenedPrompt"] = prompt
        if why == "CONTENT_FILTERED":
            rec["filtered"] = True
    rec["outcome"] = "filtered" if rec.get("filtered") else "failed"
    rec["lastError"] = why
    return False


def main():
    global KEY
    prompts_path = args.get("prompts") or os.path.join(HERE, "prompts.json")
    if not os.path.isabs(prompts_path):
        prompts_path = os.path.join(ROOT, prompts_path) if os.path.exists(os.path.join(ROOT, prompts_path)) else os.path.join(HERE, prompts_path)
    P = json.load(open(prompts_path, encoding="utf-8"))
    out_dir = P.get("outDir") or (f"scenes/{P['slug']}" if P.get("slug") else None)
    if not out_dir:
        raise SystemExit("ERROR: prompts JSON missing 'outDir' (and 'slug')")
    OUT = os.path.join(ROOT, "public", out_dir)
    os.makedirs(OUT, exist_ok=True)
    REP = os.path.join(OUT, "assets.report.json")
    rep = json.load(open(REP, encoding="utf-8")) if os.path.exists(REP) else {"images": {}}
    rep.setdefault("images", {})

    if not MOCK:
        if not os.environ.get("NVIDIA_API_KEY"):
            common = subprocess.check_output(
                ["git", "rev-parse", "--path-format=absolute", "--git-common-dir"],
                cwd=ROOT, text=True
            ).strip()
            from dotenv import load_dotenv
            load_dotenv(os.path.join(os.path.dirname(common), ".env"), override=False)
        KEY = os.environ.get("NVIDIA_API_KEY")
        if not KEY:
            print("ERROR: NVIDIA_API_KEY not found (operator provides it)")
            sys.exit(1)

    def save():
        with open(REP, "w", encoding="utf-8") as f:
            json.dump(rep, f, indent=2)

    jobs = [(s["id"], full_prompt(P, s), s, is_cutout_scene(s)) for s in P["scenes"]]
    t_all = time.time()
    counter = {"calls": 0}
    skipped_filtered = []
    net_streak = 0
    outage = None

    for jid, base, s, is_cutout in jobs:
        if ONLY and jid not in ONLY:
            continue
        sha = prompt_sha(base)
        out = os.path.join(OUT, f"{jid}.png")
        prev = rep["images"].get(jid) or {}
        if os.path.exists(out) and prev.get("sha") == sha:
            # 2026-12-05 (foundation: 15/33 cutoutStage actors shipped opaque): an image cached from before the job was a
            # cutout (mode "cutout" was not honoured before bebd1424) keeps its sha, so it was served uncut forever. A
            # cutout job whose record has no cutout mark is cut NOW from the image on disk -- no Flux call, same picture.
            if is_cutout and not prev.get("cutout"):
                raw_out = os.path.join(OUT, f"{jid}.raw.png")
                if not os.path.exists(raw_out):
                    with open(out, "rb") as f_in, open(raw_out, "wb") as f_raw:
                        f_raw.write(f_in.read())
                cut = os.environ.get("CUTOUT_PY") or os.path.join(HERE, "cutout.py")
                subprocess.check_call([sys.executable, cut, raw_out, out])
                prev["cutout"] = True
                prev["recut"] = time.strftime("%Y-%m-%dT%H:%M:%S")
                rep["images"][jid] = prev
                save()
                print(f"[RECUT] {jid}: cached image cut out (no new Flux call)")
                continue
            print(f"[CACHE] {jid}")
            continue
        if prev.get("sha") == sha and prev.get("outcome") == "filtered" and not os.path.exists(out) and not RETRY_FAILED:
            print(f"[FILTERED-UNCHANGED] {jid}: this exact prompt was refused before -- re-author it (or --retry-failed)")
            skipped_filtered.append(jid)
            continue
        sent, suffix_version, note = with_no_text(P, s)
        history = list(prev.get("history") or [])
        if prev:
            history.append({k: v for k, v in prev.items() if k != "history"})
        rec = {"sha": sha, "attempts": [], "prompt": base, "suffixVersion": suffix_version}
        if note:
            rec["suffixNote"] = note
        if history:
            rec["history"] = history
        generate_one(OUT, jid, base, sent, is_cutout, rec, counter)
        rep["images"][jid] = rec
        save()
        net_streak = net_streak + 1 if rec.get("outcome") == "network" else 0
        if net_streak >= 4:
            outage = f"NVIDIA outage suspected: {net_streak} images in a row failed on the network ({rec.get('lastError')}), not on their prompts"
            print(f"STOP: {outage} -- re-run later; cached images are kept", flush=True)
            break
        pause(1.5)

    missing = [s["id"] for s in P["scenes"] if not os.path.exists(os.path.join(OUT, f"{s['id']}.png"))]
    run = {"calls": counter["calls"], "seconds": round(time.time() - t_all, 1), "at": time.strftime("%Y-%m-%dT%H:%M:%S"),
           "missing": missing, "filteredUnchanged": skipped_filtered,
           "network": [k for k, v in rep["images"].items() if v.get("outcome") == "network" and k in missing], **({"outage": outage} if outage else {})}
    rep["lastRun"] = run
    rep["runs"] = (list(rep.get("runs") or []) + [run])[-50:]
    rep["missing"] = missing
    save()

    if args.get("sheet"):
        from PIL import Image, ImageDraw
        os.makedirs(os.path.dirname(os.path.abspath(args["sheet"])), exist_ok=True)
        tiles = [(s["id"], f"{s['id']}.png", s.get("mode", "scene")) for s in P["scenes"]]
        TW, TH, cols = 480, 270, 4
        rows = (len(tiles) + cols - 1) // cols
        sheet = Image.new("RGB", (cols * TW, rows * (TH + 28)), (235, 230, 220))
        d = ImageDraw.Draw(sheet)
        for i, (jid, fn, mode) in enumerate(tiles):
            x, y = (i % cols) * TW, (i // cols) * (TH + 28)
            p = os.path.join(OUT, fn)
            im = None
            if os.path.exists(p):
                try:
                    im = Image.open(p).convert("RGBA")
                except Exception:
                    im = None
            if im is not None:
                im.thumbnail((TW - 8, TH - 8))
                bg = Image.new("RGBA", (TW - 8, TH - 8), (24, 28, 36, 255))
                bg.alpha_composite(im, ((TW - 8 - im.width) // 2, (TH - 8 - im.height) // 2))
                sheet.paste(bg.convert("RGB"), (x + 4, y + 4))
            else:
                d.rectangle([x + 4, y + 4, x + TW - 4, y + TH - 4], outline=(160, 40, 30), width=3)
                d.text((x + 20, y + 120), "MISSING" if not os.path.exists(p) else "UNREADABLE", fill=(160, 40, 30))
            d.text((x + 8, y + TH + 6), f"{jid} · {mode}", fill=(20, 20, 20))
        sheet.save(args["sheet"])
        print("sheet:", args["sheet"])

    print("calls:", counter["calls"], "seconds:", run["seconds"])
    if run["network"]:
        print(f"NETWORK {len(run['network'])} asset(s) failed on the network, not the prompt (re-run resumes): {', '.join(run['network'])}")
    if outage:
        sys.exit(3)
    if missing:
        print(f"MISSING {len(missing)} asset(s): {', '.join(missing)}")
        sys.exit(2)


if __name__ == "__main__":
    main()

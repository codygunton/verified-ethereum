#!/usr/bin/env python3
"""Check the site's data against GitHub at the pinned commits and write generated.json.

python3 doc/site/formal/build.py [--data DIR] [--out FILE]

Every cited path and declaration is read through `gh api` at the commit that the data pins. A path
or declaration that is missing there fails the build, so the site cannot drift from the code it
cites. Fetched files are cached in .cache/, and Mermaid is downloaded once into vendor/.
"""

import argparse
import concurrent.futures
import hashlib
import itertools
import json
import os
import re
import shutil
import subprocess
import sys
import time
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
CACHE = os.path.join(HERE, ".cache")
MERMAID_URL = "https://cdn.jsdelivr.net/npm/mermaid@11/dist/mermaid.min.js"
MERMAID = os.path.join(HERE, "vendor", "mermaid.min.js")
LEANVM = "leanEthereum/leanVM"
TEMPLATE = re.compile(r"\{(\w+)\}")
VAR_TABLES = ("vars", "archVars", "pairVars")
SCOPE_KEYS = ("scheme", "arch", "os")
PROSE_KEYS = ("label", "what", "evidence", "close", "text", "gloss", "note", "title")


def gh(*args):
    """Runs `gh api` and returns its stdout, or None when the call fails."""
    r = subprocess.run(["gh", "api", *args], capture_output=True, text=True)
    return r.stdout if r.returncode == 0 else None


def cached(name, fetch):
    """Returns the cached text for `name`, fetching and storing it on a miss."""
    path = os.path.join(CACHE, name)
    if os.path.exists(path):
        with open(path, encoding="utf-8") as f:
            return f.read()
    text = fetch()
    if text is not None:
        os.makedirs(CACHE, exist_ok=True)
        with open(path, "w", encoding="utf-8") as f:
            f.write(text)
    return text


def fill(s, env, errors, fname):
    def sub(m):
        if m.group(1) not in env:
            errors.append(f"error: {fname}: unknown template variable {m.group(1)} in {s}")
            return m.group(0)
        return env[m.group(1)]

    return TEMPLATE.sub(sub, s)


def scope_matches(scope, view):
    for k in SCOPE_KEYS:
        if k in scope:
            v = scope[k]
            if not (view[k] in v if isinstance(v, list) else view[k] == v):
                return False
    return True


def source_entries(doc):
    """Yields (entry, scope) for every statement and ref that cites a source."""
    for st in doc["statements"]:
        if st.get("status") == "pending":
            continue
        scope = st.get("scope", {})
        yield {**st, "_stmt": st.get("text", True) is not False}, scope
        if "provedBy" in st:
            yield st["provedBy"], scope
    for e in doc["edges"]:
        for r in e.get("refs", []):
            yield r, {}
    for n in doc["notes"]:
        for r in n.get("refs", []):
            yield r, n.get("scope", {})


def expand(doc, fname, errors):
    """Returns {key: source} over every scheme and architecture that the entry's scope admits."""
    schemes = list(doc["vars"]) or [None]
    arches = list(doc["archVars"]) or [None]
    out = {}
    for entry, scope in source_entries(doc):
        for scheme, arch in itertools.product(schemes, arches):
            if not scope_matches(scope, {"scheme": scheme, "arch": arch, "os": "linux"}):
                continue
            env = {**doc["vars"].get(scheme, {}), **doc["archVars"].get(arch, {}),
                   **doc["pairVars"].get(f"{scheme}/{arch}", {})}
            src = {
                "repo": fill(entry.get("repo", LEANVM), env, errors, fname),
                "commit": fill(entry.get("commit", doc["commit"]), env, errors, fname),
                "path": fill(entry["path"], env, errors, fname),
                "decl": fill(entry.get("decl", ""), env, errors, fname),
                "stmt": entry.get("_stmt", False),
                "file": fname,
            }
            k = f"{src['repo']}@{src['commit']}:{src['path']}#{src['decl']}"
            if k in out:
                out[k]["stmt"] |= src["stmt"]
            else:
                out[k] = src
    return out


def check_templates(doc, fname, errors):
    """Every {name} in the file's prose must name a variable of the file."""
    names = {n for t in VAR_TABLES for table in doc[t].values() for n in table}

    def walk(x):
        if isinstance(x, dict):
            for k, v in x.items():
                if k in VAR_TABLES:
                    continue
                if isinstance(v, str) and k in PROSE_KEYS:
                    for m in TEMPLATE.finditer(v):
                        if m.group(1) not in names:
                            errors.append(f"error: {fname}: unknown template variable {m.group(1)} in {v}")
                else:
                    walk(v)
        elif isinstance(x, list):
            for v in x:
                walk(v)

    walk(doc)


def tree(commit):
    text = cached(f"tree-{commit}.json", lambda: gh(f"repos/{LEANVM}/git/trees/{commit}?recursive=1"))
    if text is None:
        sys.exit(f"error: cannot fetch the tree of {LEANVM} at {commit}")
    t = json.loads(text)
    if t.get("truncated"):
        sys.exit(f"error: the tree of {LEANVM} at {commit} is truncated")
    return {e["path"] for e in t["tree"] if e["type"] == "blob"}


def file_text(repo, commit, path):
    name = hashlib.sha1(f"{repo}@{commit}:{path}".encode()).hexdigest() + ".txt"
    return cached(name, lambda: gh("-H", "Accept: application/vnd.github.raw",
                                   f"repos/{repo}/contents/{path}?ref={commit}"))


def decl_regex(decl):
    short = re.escape(decl.split(".")[-1])
    return re.compile(r"^(?:@\[[^\]]*\]\s*)?(?:(?:public|private|protected|noncomputable)\s+)*"
                      r"(?:theorem|lemma|def|abbrev|structure|class|inductive|instance)\s+"
                      rf"(?:[\w.']+\.)?{short}(?![\w'])")


def span(lines, d):
    """Returns the 1-based lines (s, e) of the declaration at line d, with its attributes and docstring."""
    s = d
    while s > 1 and lines[s - 2].lstrip().startswith("@["):
        s -= 1
    if s > 1 and lines[s - 2].rstrip().endswith("-/"):
        for i in range(s - 1, 0, -1):
            head = lines[i - 1].lstrip()
            if head.startswith("/-"):
                if head.startswith("/--"):
                    s = i
                break
    nonblank = [i for i in range(d, len(lines) + 1) if lines[i - 1].strip()]
    e = nonblank[-1] if nonblank else d
    last = d
    for i in range(d, len(lines) + 1):
        if not lines[i - 1].strip():
            nxt = next((j for j in range(i + 1, len(lines) + 1) if lines[j - 1].strip()), None)
            if nxt is not None and not lines[nxt - 1][0].isspace():
                e = last
                break
        else:
            last = i
    return s, e


def fetch_jobs(run, needed):
    jobs = {}
    page = 1
    while True:
        for attempt in range(3):
            text = gh(f"repos/{LEANVM}/actions/runs/{run}/jobs?per_page=30&page={page}&filter=latest")
            if text is not None:
                break
            time.sleep(5)
        else:
            print("warn: jobs API failed; linking the run", file=sys.stderr)
            return {n: f"https://github.com/{LEANVM}/actions/runs/{run}" for n in needed}, False
        got = json.loads(text)["jobs"]
        if not got:
            return {n: u for n, u in jobs.items() if n in needed}, True
        for j in got:
            jobs.setdefault(j["name"], j["html_url"])
        page += 1


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", default=os.path.join(HERE, "data"))
    ap.add_argument("--out", default=os.path.join(HERE, "generated.json"))
    args = ap.parse_args()

    if shutil.which("gh") is None:
        print("error: gh not found; install the GitHub CLI and run gh auth login", file=sys.stderr)
        sys.exit(2)

    if not os.path.exists(MERMAID):
        os.makedirs(os.path.dirname(MERMAID), exist_ok=True)
        try:
            urllib.request.urlretrieve(MERMAID_URL, MERMAID + ".part")
        except OSError as e:
            print(f"error: cannot download {MERMAID_URL}: {e}", file=sys.stderr)
            sys.exit(1)
        os.replace(MERMAID + ".part", MERMAID)

    def load(rel):
        with open(os.path.join(args.data, rel), encoding="utf-8") as f:
            return json.load(f)

    load("site.json")
    docs = {name: load(name) for name in ("signatures.json", "verifier.json")}
    releases = {f"releases/{n}": load(f"releases/{n}")
                for n in sorted(os.listdir(os.path.join(args.data, "releases"))) if n.endswith(".json")}

    errors = []
    sources = {}
    for fname, doc in docs.items():
        check_templates(doc, fname, errors)
        for k, src in expand(doc, fname, errors).items():
            if k in sources:
                sources[k]["stmt"] |= src["stmt"]
            else:
                sources[k] = src

    trees = {}
    texts = {}
    need_text = {(s["repo"], s["commit"], s["path"]) for s in sources.values() if s["decl"] or s["repo"] != LEANVM}
    with concurrent.futures.ThreadPoolExecutor(8) as pool:
        for c in {s["commit"] for s in sources.values() if s["repo"] == LEANVM}:
            trees[c] = pool.submit(tree, c)
        for t in need_text:
            texts[t] = pool.submit(file_text, *t)
        trees = {c: f.result() for c, f in trees.items()}
        texts = {t: f.result() for t, f in texts.items()}

    statements, refs = {}, {}
    for k, s in sources.items():
        repo, commit, path, decl = s["repo"], s["commit"], s["path"], s["decl"]
        is_dir = False
        if repo == LEANVM:
            blobs = trees[commit]
            if path not in blobs:
                is_dir = any(b.startswith(path + "/") for b in blobs)
                if not is_dir:
                    errors.append(f"error: {s['file']}: path not found at {commit[:8]}: {path}")
                    continue
        elif texts[(repo, commit, path)] is None:
            errors.append(f"error: {s['file']}: path not found at {commit[:8]}: {path}")
            continue
        base = f"https://github.com/{repo}/{'tree' if is_dir else 'blob'}/{commit}/{path}"
        if not decl:
            refs[k] = {"url": base, "line": None}
            continue
        lines = texts[(repo, commit, path)].split("\n")
        rx = decl_regex(decl)
        d = next((i for i, line in enumerate(lines, 1) if rx.match(line)), None)
        if d is None:
            errors.append(f"error: {s['file']}: declaration {decl} not found in {path} at {commit[:8]}")
            continue
        refs[k] = {"url": f"{base}#L{d}", "line": d}
        if s["stmt"]:
            a, b = span(lines, d)
            statements[k] = {"url": f"{base}#L{a}-L{b}", "start": a, "lines": lines[a - 1:b]}

    jobs = {}
    for fname, rel in releases.items():
        needed = set(rel["proofJobs"])
        for x in rel["channels"] + rel["artifacts"]:
            needed.update(x["jobs"])
            needed.update(x.get("checkedIn", []))
        found, validate = fetch_jobs(rel["run"], needed)
        if validate:
            errors += [f"error: {fname}: job not found in run {rel['run']}: {n}" for n in sorted(needed - found.keys())]
        jobs.update(found)

    if errors:
        for e in errors:
            print(e, file=sys.stderr)
        sys.exit(1)
    with open(args.out, "w", encoding="utf-8") as f:
        json.dump({"statements": statements, "refs": refs, "jobs": jobs}, f, indent=1, ensure_ascii=False)
    print(f"ok: {len(statements)} statements, {len(refs)} refs, {len(jobs)} jobs -> {args.out}")


if __name__ == "__main__":
    main()

#!/usr/bin/env python3
"""Check the site's data against GitHub at the pinned commits and write generated.json.

python3 build.py [--data DIR] [--out FILE]

Every cited path and declaration is read through `gh api` at the commit that the data pins. A path
or declaration that is missing there fails the build. This checks references, not the claims
the site makes about them. Fetched files are cached in .cache/. `npm run build` runs this script, then Vite.
"""

import argparse
import ast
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
from pathlib import Path

import catalog

HERE = os.path.dirname(os.path.abspath(__file__))
CACHE = os.path.join(HERE, ".cache")
LEANVM = catalog.VM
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
        if st.get("status") == "pending" and st["commit"] != doc["stub"]["head"]:
            sys.exit(f"error: {st['decl']} does not match the pinned proposal")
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
                "repo": fill(entry.get("repo", doc.get("repo", LEANVM)), env, errors, fname),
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


def check_inline_refs(doc, fname, errors):
    if not doc.get("inlineRefs"):
        return

    def check(refs, passages, location):
        cited = {int(i) for text in passages for i in re.findall(r"\[[^\]]+\]\[(\d+)\]", text)}
        if cited != set(range(1, len(refs) + 1)):
            errors.append(f"error: {fname}: inline citations do not match refs for {location}")

    for edge in doc["edges"]:
        check(edge.get("refs", []), (edge.get(k, "") for k in ("what", "evidence", "close")), edge["label"])
    for note in doc["notes"]:
        for override in note.get("edges", {}).values():
            check(note.get("refs", []), [override["note"]], note["id"])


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
                      rf"(?:[\w.']+\.)?{short}(?![\w'.])")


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


def fetch_jobs(release, needed):
    run = release["run"]
    jobs = {}
    page = 1
    while True:
        for attempt in range(3):
            text = gh(f"repos/{LEANVM}/actions/runs/{run}/jobs?per_page=30&page={page}&filter=latest")
            if text is not None:
                break
            time.sleep(5)
        else:
            sys.exit(f"error: could not verify release jobs in run {run}, page {page}")
        response = json.loads(text)
        for job in response["jobs"]:
            if job["name"] not in needed:
                continue
            if job["head_sha"] != release["commit"] or job["head_branch"] != release["tag"]:
                sys.exit(f"error: job {job['name']} in run {run} does not match the release")
            if job["conclusion"] != "success":
                sys.exit(f"error: job {job['name']} in run {run}: {job['conclusion']}")
            jobs[job["name"]] = job["html_url"]
        if page * 30 >= response["total_count"]:
            return jobs
        page += 1


def website_update(out):
    """Keep local-only commits inspectable without depending on a public GitHub branch."""
    def git(*args):
        return subprocess.check_output(["git", *args], cwd=HERE, text=True)

    rev, date = git("log", "-1", "--format=%H %cs", "--", ".").strip().split()
    patch = git("show", "--no-color", "--format=fuller", rev, "--", ".")
    if Path(out).resolve() == Path(HERE, "generated.json"):
        Path(HERE, "public", "last-update.txt").write_text(patch, encoding="utf-8")
    return {"commit": rev, "date": date}


def passage(lines, match, path):
    hits = [i for i, line in enumerate(lines) if match in line]
    if len(hits) != 1:
        sys.exit(f"error: {path}: expected one occurrence of {match!r}, found {len(hits)}")
    start = hits[0]
    end = start + 1
    if path.endswith(".py") and match.startswith("def "):
        node = next(n for n in ast.parse("\n".join(lines)).body if n.lineno == end)
        end = node.end_lineno
    elif path.endswith(".tex"):
        while end < len(lines) and lines[end].strip() and end < start + 7:
            end += 1
    return start + 1, end


def link_lines(section, lean, mapping):
    """The authored map runs from Python to Lean. A string explains a Python-only line."""
    def numbers(excerpt):
        return {n for n, text in enumerate(excerpt["lines"], excerpt["start"]) if text.strip()}

    python_lines = numbers(section)
    if "extra" in section:
        python_lines.update(numbers(section["extra"]))
    reverse = {n: [] for n in numbers(lean)}
    decl = section["decl"]
    if set(mapping) != {str(n) for n in python_lines}:
        sys.exit(f"error: {decl}: Python line map does not match the pinned source")
    for n, targets in mapping.items():
        if isinstance(targets, str) and targets.strip():
            continue
        if not isinstance(targets, list) or not targets or any(t not in reverse for t in targets):
            sys.exit(f"error: {decl}: invalid Lean targets for Python line {n}")
        for target in targets:
            reverse[target].append(int(n))
    for n, targets in reverse.items():
        if not targets:
            sys.exit(f"error: {decl}: missing Python correspondence for Lean line {n}")
    section["links"] = {"Python": mapping, "Lean": reverse}


def register_pages(specs, pages, release, sources):
    def add(ref, statement=False):
        repo, rev, path = ref["repo"], ref["commit"], ref["path"]
        decl = ref.get("decl", "")
        if not re.fullmatch(r"[a-f0-9]{40}", rev):
            sys.exit(f"error: expected a pinned commit for {repo}:{path}")
        key = f"{repo}@{rev}:{path}#{decl}"
        if key not in sources:
            sources[key] = dict(repo=repo, commit=rev, path=path, decl=decl, stmt=statement, file="catalog")
        elif statement:
            sources[key]["stmt"] = True

    pins = {s["repo"]: s["commit"] for s in release["specs"]}
    pins[LEANVM] = release["commit"]
    for name, spec in specs.items():
        repo, rev = spec["repo"], spec["commit"]
        if repo != LEANVM:
            add(dict(repo=repo, commit=rev, path="formal/README.md"))
        for section in spec["sections"]:
            add(dict(repo=repo, commit=rev, path=section["formal"], decl=section["decl"]), True)
            add(dict(repo=repo, commit=rev, path=section["path"]))
        for role, page in pages[name].items():
            for entry in page["statements"]:
                add(entry, True)
                if "provedBy" in entry:
                    add(entry["provedBy"])
            if role == "protocol":
                continue
            graph = "from" in page["steps"][0]
            for item in page["steps"]:
                if not item["refs"] or not item["what"] or not item["evidence"]:
                    sys.exit(f"error: missing evidence for {name}/{role}: {item['label']}")
                if ("from" in item) != graph or ("to" in item) != graph:
                    sys.exit(f"error: incomplete graph for {name}/{role}: {item['label']}")
                for ref in item["refs"]:
                    add(ref)
    for repo, rev in pins.items():
        for path in (["doc/leanvm/main.tex", "formal/Spec/LeanVm.lean"] if repo == LEANVM else ["formal/README.md"]):
            add(dict(repo=repo, commit=rev, path=path))
    if release["tag"] not in Path(HERE, "public", "pipeline.html").read_text():
        sys.exit("error: review the assembly pipeline for this release")


def client_sources(clients):
    """Check each revision separately. Never use a development result for a release."""
    files = {}
    for name, client in clients.items():
        snapshots = client["snapshots"]
        if client["layer"] not in ("Consensus", "Execution") or not any(s["kind"] == "Release" for s in snapshots):
            sys.exit(f"error: missing client layer or release for {name}")
        if len({s["commit"] for s in snapshots}) != len(snapshots):
            sys.exit(f"error: duplicate client revision for {name}")
        for snapshot in snapshots:
            commit = snapshot["commit"]
            if not re.fullmatch(r"[0-9a-f]{40}", commit) or snapshot["kind"] not in ("Release", "Development"):
                sys.exit(f"error: invalid revision for {name}: {commit}")
            if snapshot["kind"] == "Release":
                repo, tag = client["repo"], snapshot["label"]
                if snapshot["url"] != f"https://github.com/{repo}/releases/tag/{tag}":
                    sys.exit(f"error: inconsistent release link for {name}: {tag}")
            rows = snapshot["rows"]
            if not rows or len({row["component"] for row in rows}) != len(rows):
                sys.exit(f"error: missing or duplicate components for {name}@{commit}")
            for row in rows:
                if row["integrated"] != "Yes" and row["verified"] == "Yes":
                    sys.exit(f"error: verified without integration for {name}@{commit}")
                for field, link in (("integrated", "source"), ("verified", "check")):
                    url = row[link]
                    if row[field] not in ("Yes", "No", "Unknown"):
                        sys.exit(f"error: invalid {field} status for {name}@{commit}")
                    match = re.fullmatch(r"https://github.com/([^/]+/[^/]+)/blob/([0-9a-f]{40})/([^#]+)(?:#L(\d+)(?:-L(\d+))?)?", url)
                    if not match:
                        sys.exit(f"error: expected pinned evidence for {name}: {url}")
                    repo, rev, path, start, end = match.groups()
                    if repo == snapshot.get("repo", client["repo"]) and rev != commit:
                        sys.exit(f"error: evidence for a different {name} revision: {url}")
                    key = repo, rev, path
                    files[key] = max(files.get(key, 1), int(end or start or 1))
    return files


def check_assurance(records, specs, pages, release, xmss):
    expected = {f"{name}/{role}" for name, roles in pages.items() for role in {*roles, "verifier"}}
    if set(records) != expected:
        sys.exit(f"error: assurance records differ from components: {set(records) ^ expected}")
    for key, record in records.items():
        name, role = key.split("/")
        if record["audit"] not in (None, "unscheduled", "scheduled", "in progress", "done"):
            sys.exit(f"error: invalid audit status for {key}")
        if role == "protocol":
            pin = specs[name]
        elif role == "contract":
            pin = pages[name][role]["statements"][0]
        elif key == "xmss/verifier":
            pin = xmss
        else:
            pin = dict(repo=LEANVM, commit=release["commit"])
        repo = pin["repo"]
        for url in (record["tests"], record["fuzz"]):
            if not url:
                continue
            prefix = f"https://github.com/{repo}/"
            if url.startswith(f"{prefix}blob/{pin['commit']}/"):
                continue
            job = re.fullmatch(r"actions/runs/(\d+)/job/(\d+)", url.removeprefix(prefix))
            if not job:
                sys.exit(f"error: unpinned test evidence for {key}: {url}")
            run, number = job.groups()
            raw = cached(f"test-job-{number}", lambda: gh(f"repos/{repo}/actions/jobs/{number}",
                         "--jq", "[.run_id,.head_sha,.conclusion] | @tsv"))
            if not raw or raw.split() != [run, pin["commit"], "success"]:
                sys.exit(f"error: cannot confirm test job for {key}: {url}")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", default=os.path.join(HERE, "data"))
    ap.add_argument("--out", default=os.path.join(HERE, "generated.json"))
    args = ap.parse_args()

    if shutil.which("gh") is None:
        print("error: gh not found; install the GitHub CLI and run gh auth login", file=sys.stderr)
        sys.exit(2)

    def load(rel):
        with open(os.path.join(args.data, rel), encoding="utf-8") as f:
            return json.load(f)

    site = load("site.json")
    latest = (gh(f"repos/{LEANVM}/releases/latest", "--jq", ".tag_name") or "").strip()
    if not latest.startswith("bindings-v"):
        sys.exit("error: cannot resolve latest leanVM bindings release")
    xmss_path = "pipelines/xmss-verifier.json"
    docs = {name: load(name) for name in ("signatures.json", "verifier.json", xmss_path)}
    xmss = docs[xmss_path]
    releases = {f"releases/{n}": load(f"releases/{n}")
                for n in sorted(os.listdir(os.path.join(args.data, "releases"))) if n.endswith(".json")}

    errors = []
    sources = {}
    for fname, doc in docs.items():
        check_templates(doc, fname, errors)
        check_inline_refs(doc, fname, errors)
        for k, src in expand(doc, fname, errors).items():
            if k in sources:
                sources[k]["stmt"] |= src["stmt"]
            else:
                sources[k] = src

    release = releases[f"releases/{site['release']}.json"]
    specs = load("schemes.json")
    specs["vm"] = catalog.vm_spec(release["commit"])
    pages = catalog.endpoints(specs, load)
    check_assurance(load("assurance.json"), specs, pages, release, xmss)
    register_pages(specs, pages, release, sources)
    clients = {path.stem: load(f"clients/{path.name}") for path in sorted(Path(args.data, "clients").glob("*.json"))}
    for client in clients.values():
        client["snapshots"] = [s for s in client["snapshots"] if s["kind"] == "Release"]
    evidence = client_sources(clients)
    libraries = load("libraries.json")
    for name, lib in libraries.items():
        if name in clients or lib["url"] != f"https://github.com/{lib['repo']}/releases/tag/{lib['label']}":
            sys.exit(f"error: invalid library release for {name}")
    release_pins = {pin["repo"]: pin["commit"] for pin in release["specs"]}
    for doc in docs.values():
        if doc.get("repo", LEANVM) == LEANVM and doc["commit"] != release["commit"]:
            sys.exit(f"error: {doc['id']} commit does not match {release['tag']}")
    for name, row in docs["signatures.json"]["vars"].items():
        repo = specs[name]["repo"]
        if (row["schemeRepo"], row["schemeCommit"]) != (repo, release_pins[repo]):
            sys.exit(f"error: {name} has inconsistent scheme pins")

    trees = {}
    texts = {}
    need_text = {(s["repo"], s["commit"], s["path"]) for s in sources.values() if s["decl"] or s["repo"] != LEANVM}
    for spec in specs.values():
        need_text.update((spec["repo"], spec["commit"], s["path"]) for s in spec["sections"])
    need_text.update(evidence)
    with concurrent.futures.ThreadPoolExecutor(8) as pool:
        tags = {(client["repo"], s["label"], s["commit"]):
                pool.submit(gh, f"repos/{client['repo']}/commits/{s['label']}", "--jq", ".sha")
                for client in clients.values() for s in client["snapshots"] if s["kind"] == "Release"}
        for lib in libraries.values():
            repo, tag = lib["repo"], lib["label"]
            tags[repo, tag, lib["commit"]] = pool.submit(gh, f"repos/{repo}/commits/{tag}", "--jq", ".sha")
        repo, tag = xmss["repo"], xmss["release"]
        tags[repo, tag, xmss["commit"]] = pool.submit(gh, f"repos/{repo}/commits/{tag}", "--jq", ".sha")
        for c in {s["commit"] for s in sources.values() if s["repo"] == LEANVM}:
            trees[c] = pool.submit(tree, c)
        for t in need_text:
            texts[t] = pool.submit(file_text, *t)
        trees = {c: f.result() for c, f in trees.items()}
        texts = {t: f.result() for t, f in texts.items()}

    for (repo, tag, commit), result in tags.items():
        if (result.result() or "").strip() != commit:
            errors.append(f"error: cannot confirm {repo} tag {tag} at {commit}")
    for key, last in evidence.items():
        if not texts[key] or len(texts[key].splitlines()) < last:
            errors.append(f"error: missing client evidence at {key} line {last}")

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
        hits = [i for i, line in enumerate(lines, 1) if rx.match(line)]
        if len(hits) != 1:
            errors.append(f"error: {s['file']}: expected one {decl} in {path} at {commit[:8]}, found {hits}")
            continue
        d = hits[0]
        refs[k] = {"url": f"{base}#L{d}", "line": d}
        if s["stmt"]:
            a, b = span(lines, d)
            kind = re.search(r"\b(theorem|lemma|def|abbrev|structure|class|inductive|instance)\b", lines[d - 1])[1]
            if kind in ("theorem", "lemma"):
                # Stop at the start of a tactic proof, not at its first blank line.
                b = next((i for i in range(d, b + 1) if lines[i - 1].rstrip().endswith(":= by")), b)
            statements[k] = {"url": f"{base}#L{a}-L{b}", "start": a, "lines": lines[a - 1:b], "kind": kind}

    mappings = load("lines.json")
    for spec in specs.values():
        repo, rev = spec["repo"], spec["commit"]
        for section in spec["sections"]:
            path = section["path"]
            text = texts[repo, rev, path]
            if text is None:
                sys.exit(f"error: could not read {path} at {rev}")
            lines = text.splitlines()
            def excerpt(match):
                a, b = passage(lines, match, path)
                return dict(start=a, lines=lines[a - 1:b],
                            url=f"https://github.com/{repo}/blob/{rev}/{path}#L{a}-L{b}")

            section.update(excerpt(section["match"]))
            if "also" in section:
                section["extra"] = excerpt(section["also"])
            if path.endswith(".py"):
                decl = section["decl"]
                key = f"{repo}@{rev}:{section['formal']}#{decl}"
                if key in statements:
                    link_lines(section, statements[key], mappings.pop(decl, {}))
    if mappings:
        errors.append(f"error: unused line maps: {', '.join(mappings)}")

    jobs = {}
    for fname, rel in releases.items():
        needed = set(rel["proofJobs"])
        for x in rel["channels"] + rel["artifacts"]:
            needed.update(x["jobs"])
            needed.update(x.get("checkedIn", []))
        found = fetch_jobs(rel, needed)
        errors += [f"error: {fname}: job not found in run {rel['run']}: {n}" for n in sorted(needed - found.keys())]
        if rel is release:
            jobs.update(found)

    if errors:
        for e in errors:
            print(e, file=sys.stderr)
        sys.exit(1)
    with open(args.out, "w", encoding="utf-8") as f:
        json.dump({"statements": statements, "refs": refs, "jobs": jobs, "specs": specs,
                   "pages": pages, "release": release, "latest": latest, "clients": clients, "libraries": libraries,
                   "update": website_update(args.out)}, f, indent=1, ensure_ascii=False)
    print(f"ok: {len(statements)} statements, {len(refs)} refs, {len(jobs)} jobs, "
          f"{len(tags)} artifact releases, {len(evidence)} client sources -> {args.out}")


if __name__ == "__main__":
    main()

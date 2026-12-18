"use strict";
// The site renders data/*.json and generated.json (written by build.py). Every view is computed from
// the data: a note or statement appears wherever its scope matches the selected cell.

const LEANVM = "leanEthereum/leanVM";
const GH = "https://github.com/";
const app = document.getElementById("app");
const esc = s => String(s).replaceAll("&", "&amp;").replaceAll("<", "&lt;")
  .replaceAll(">", "&gt;").replaceAll('"', "&quot;");
const fill = (s, vars) => String(s).replace(/\{(\w+)\}/g, (m, k) => k in vars ? vars[k] : m);
const key = (repo, commit, path, decl) => `${repo}@${commit}:${path}#${decl || ""}`;
const chip = (status, text) => `<span class="chip ${status}">${esc(text)}</span>`;
const ext = (url, text) => `<a href="${esc(url)}" target="_blank" rel="noopener">${text}</a>`;
const CODE = /_|::|\/|\w\.\w|^-|^check-/;
const KEYWORDS = /\b(theorem|lemma|def|abbrev|where|structure|inductive|if|then|else|by|do|let|return|fun|noncomputable|match|with|import|namespace|open|end|private|public)\b|[0-9][_\d]*/g;
const STROKE = {proved: "#006c64", checked: "#b26a00", trusted: "#6951a7", untrusted: "#8a9bab", gap: "#b42318", pending: "#2f5f8f"};
const NOTE_CHIP = {assumption: "untrusted", gap: "gap", difference: "checked"};

let site, sig, ver, rel, gen;
let routeToken = 0, mapCount = 0;

// Wraps code-like tokens (paths, identifiers, flags) in <code>; hyphenated words stay prose.
function prose(s) {
  return String(s).split(" ").map(tok => {
    let [, pre, rest, post] = tok.match(/^(\(?)(.*?)([.,):;]*)$/s);
    while (post.startsWith(")") && rest.split("(").length > rest.split(")").length) {
      rest += ")";
      post = post.slice(1);
    }
    return rest && CODE.test(rest) ? `${esc(pre)}<code>${esc(rest)}</code>${esc(post)}` : esc(tok);
  }).join(" ");
}

function matches(scope, view) {
  return Object.entries(scope || {}).every(([k, v]) => Array.isArray(v) ? v.includes(view[k]) : view[k] === v);
}

function viewOf(packageId, platformId, scheme) {
  const pkg = site.packages.find(p => p.id === packageId);
  const plat = site.platforms.find(p => p.id === platformId);
  const delivery = plat.os !== "linux" ? "none" : pkg.byPlatform?.[plat.id] ?? pkg.linux;
  return {scheme, package: pkg.id, platform: plat.id, arch: plat.arch, os: plat.os, delivery, wrapper: pkg.wrapper};
}

const cellRoute = v => `#/signatures/${v.package}/${v.platform}/${v.scheme}`;
const sameCell = (a, b) => a.package === b.package && a.platform === b.platform && a.scheme === b.scheme;
const varsOf = (doc, v) => ({...doc.vars[v.scheme], ...doc.archVars[v.arch], ...doc.pairVars[`${v.scheme}/${v.arch}`]});

function source(doc, r, vars) {
  const repo = fill(r.repo || LEANVM, vars), commit = fill(r.commit || doc.commit, vars);
  const path = fill(r.path, vars), decl = fill(r.decl || "", vars);
  return {repo, commit, path, decl, key: key(repo, commit, path, decl)};
}

function refLink(doc, r, vars) {
  const s = source(doc, r, vars), g = gen.refs[s.key];
  const text = esc(s.decl || s.path);
  return g ? `<a href="${esc(g.url)}" target="_blank" rel="noopener" title="${esc(s.path)}">${text}</a>` : `<span>${text}</span>`;
}

const jobLink = name => gen.jobs[name] ? ext(gen.jobs[name], esc(name)) : `<span>${esc(name)}</span>`;

// The data's edges with each matching note's override applied, in file order.
function effectiveEdges(doc, view) {
  const edges = doc.edges.map(e => ({...e, here: []}));
  const byId = new Map(edges.map(e => [e.id, e]));
  for (const n of doc.notes) {
    if (!n.edges || !matches(n.scope, view)) continue;
    for (const [id, o] of Object.entries(n.edges)) {
      const e = byId.get(id);
      if (o.status) e.status = o.status;
      e.here.push({text: o.note, title: n.title});
    }
  }
  return edges;
}

function mermaidText(doc, edges, vars) {
  const q = s => fill(s, vars).replaceAll('"', "#quot;");
  const out = ["flowchart TD"];
  for (const c of doc.clusters) {
    out.push(`  subgraph ${c.id}["${q(site.claimTitles[c.claim])}"]`);
    for (const n of c.nodes) out.push(`    ${n}["${q(doc.nodes[n])}"]`);
    out.push("  end");
  }
  for (const e of edges) out.push(`  ${e.from} -->|"${q(e.label)}"| ${e.to}`);
  edges.forEach((e, i) => {
    const dash = e.status === "gap" ? ",stroke-dasharray:6 4" : e.status === "pending" ? ",stroke-dasharray:3 3" : "";
    out.push(`  linkStyle ${i} stroke:${STROKE[e.status]},stroke-width:2.5px${dash}`);
  });
  return out.join("\n");
}

function activate(id, scroll) {
  for (const x of app.querySelectorAll(".map g.edgeLabel.active, .card.active")) x.classList.remove("active");
  app.querySelector(`.map g.edgeLabel[data-edge="${id}"]`)?.classList.add("active");
  const card = document.getElementById("edge-" + id);
  card?.classList.add("active");
  if (scroll) card?.scrollIntoView({block: "nearest", behavior: "smooth"});
}

const legend = (entries) => `<div class="legend">${Object.entries(entries)
  .map(([k, t]) => `<span>${chip(k, k)} ${esc(t)}</span>`).join("")}</div>`;

// The trust map's container, its legend and one card per edge. drawMap fills the container.
function trustMapHtml(doc, edges, vars) {
  return `<div class="map"><button class="pin" type="button" data-natural>Natural size</button><div class="svg"></div></div>
    ${legend(site.edgeLegend)}
    <div class="cards">${edges.map(e => `<div class="card${e.here.length ? " here" : ""}" id="edge-${e.id}" data-status="${e.status}">
      <h4>${esc(fill(e.label, vars))} ${chip(e.status, e.status)}</h4>
      <p>${prose(fill(e.what, vars))}</p>
      ${e.evidence ? `<p><strong>Evidence.</strong> ${prose(fill(e.evidence, vars))}</p>` : ""}
      ${e.close ? `<p><strong>To close.</strong> ${prose(fill(e.close, vars))}</p>` : ""}
      ${e.here.map(h => `<p><strong>Here (${esc(fill(h.title, vars))}).</strong> ${prose(fill(h.text, vars))}</p>`).join("")}
      ${e.refs?.length ? `<div class="refs">${e.refs.map(r => refLink(doc, r, vars)).join("")}</div>` : ""}
    </div>`).join("")}</div>`;
}

async function drawMap(doc, edges, vars, token) {
  const box = app.querySelector(".map");
  box.querySelector("[data-natural]").addEventListener("click", () => box.classList.toggle("natural"));
  for (const card of app.querySelectorAll(".card")) {
    card.addEventListener("click", ev => ev.target.closest("a") || activate(card.id.slice(5), false));
  }
  const {svg} = await mermaid.render("tm" + (++mapCount), mermaidText(doc, edges, vars));
  if (token !== routeToken) return;
  box.querySelector(".svg").innerHTML = svg;
  for (const g of box.querySelectorAll("g.edgeLabel")) {
    const n = parseInt(g.textContent);
    if (Number.isNaN(n)) continue;
    g.dataset.edge = n;
    g.addEventListener("click", () => activate(String(n), true));
  }
}

function codebox(st, label) {
  const end = st.start + st.lines.length - 1;
  let comment = false;
  const rows = st.lines.map((text, i) => {
    const muted = comment || /^\s*(\/-|--)/.test(text);
    if (text.trimStart().startsWith("/-")) comment = true;
    if (text.includes("-/")) comment = false;
    const html = muted ? esc(text) : esc(text).replace(KEYWORDS, t => /^\d/.test(t) ? `<i>${t}</i>` : `<strong>${t}</strong>`);
    return `<span class="line${muted ? " comment" : ""}" data-line="${st.start + i}">${html}</span>`;
  });
  return `<div class="codebox"><div class="filebar">
    ${ext(st.url, `${esc(label)} <span>L${st.start}–${end}</span>`)}
    ${ext(st.url, "GitHub ↗")}</div><div class="listing" role="code">${rows.join("\n")}</div></div>`;
}

function statementHtml(doc, s, vars) {
  const src = source(doc, s, vars);
  const label = src.repo === LEANVM ? src.path : `${src.repo}: ${src.path}`;
  const pending = s.status === "pending";
  let h = `<div class="stmt"><h4>${esc(src.decl)}${pending ? " " + chip("pending", "in review") : ""}</h4>
    <p>${prose(fill(s.gloss, vars))}</p>`;
  if (pending) h += `<p>${ext(`${GH}${LEANVM}/pull/${s.pr}/files`, `${esc(src.path)} in #${s.pr}`)}</p>`;
  else if (s.text !== false && gen.statements[src.key]) h += codebox(gen.statements[src.key], label);
  else if (gen.refs[src.key]) h += `<p>${ext(gen.refs[src.key].url, esc(label))}</p>`;
  if (s.provedBy) h += `<p>Proved by ${refLink(doc, s.provedBy, vars)}</p>`;
  return h + "</div>";
}

function statementsHtml(doc, view, vars) {
  let h = "<h2>Statements</h2>";
  for (const n of [1, 2, 3]) {
    const list = doc.statements.filter(s => s.claim === n && matches(s.scope, view));
    if (list.length) h += `<h3>${esc(site.claimTitles[n])}</h3>` + list.map(s => statementHtml(doc, s, vars)).join("");
  }
  return h;
}

function scopeChips(scope) {
  return Object.entries(scope).map(([k, v]) =>
    chip("scope", [].concat(v).map(x => site.scopeLabels[k]?.[x] ?? x).join(" or "))).join(" ");
}

function noteLinks(doc, n, vars, withRefs) {
  const links = [];
  if (n.issue) links.push(ext(`${GH}${LEANVM}/issues/${n.issue}`, `issue #${n.issue}`));
  if (n.url) links.push(ext(n.url, esc(n.url.replace(GH, ""))));
  if (withRefs) for (const r of n.refs || []) links.push(refLink(doc, r, vars));
  return links.length ? `<div class="refs">${links.join("")}</div>` : "";
}

function noteHtml(doc, n, vars, here, extra = "") {
  return `<div class="note${here ? " here" : ""}"><h4>${esc(fill(n.title, vars))} ${chip(NOTE_CHIP[n.kind], n.kind)}${extra}</h4>
    <p>${prose(fill(n.text, vars))}</p>${noteLinks(doc, n, vars, true)}</div>`;
}

// One line per note, for the comparison with the baseline: the full text is in the list above.
function noteLine(doc, n, vars, here) {
  return `<div class="note${here ? " here" : ""}"><h4>${esc(fill(n.title, vars))} ${chip(NOTE_CHIP[n.kind], n.kind)} ${scopeChips(n.scope)}</h4>
    ${noteLinks(doc, n, vars, false)}</div>`;
}

function firstCell(scope) {
  for (const s of Object.keys(sig.vars)) for (const p of site.packages) for (const pl of site.platforms) {
    const v = viewOf(p.id, pl.id, s);
    if (matches(scope, v)) return v;
  }
}

const option = (v, label, current, detail = "") =>
  `<a href="${cellRoute(v)}"${current ? ' aria-current="page"' : ""}>${esc(label)}${detail ? ` <span>${esc(detail)}</span>` : ""}</a>`;

function renderEndpoint(parts, token) {
  const b = sig.baseline;
  let [pkgId = b.package, platId = b.platform, scheme = b.scheme] = parts;
  const known = site.packages.some(p => p.id === pkgId) && site.platforms.some(p => p.id === platId) && scheme in sig.vars;
  if (!known) [pkgId, platId, scheme] = [b.package, b.platform, b.scheme];
  const view = viewOf(pkgId, platId, scheme), base = viewOf(b.package, b.platform, b.scheme);
  const isBase = sameCell(view, base);
  const vars = varsOf(sig, view), baseVars = varsOf(sig, base);
  const pkg = site.packages.find(p => p.id === pkgId), plat = site.platforms.find(p => p.id === platId);
  const name = sig.vars[scheme].name, cell = site.deliveries[view.delivery];
  const edges = effectiveEdges(sig, view);
  const showMap = view.delivery !== "none";
  const label = v => site.deliveries[v.delivery].label;

  const aside = `<aside><div class="rootList">
    <h3>Scheme</h3>${Object.entries(sig.vars).map(([s, sv]) => option(viewOf(pkgId, platId, s), sv.name, s === scheme)).join("")}
    <h3>Platform</h3>${site.platforms.map(p => { const v = viewOf(pkgId, p.id, scheme); return option(v, p.label, p.id === platId, label(v)); }).join("")}
    <h3>Package</h3>${site.packages.map(p => { const v = viewOf(p.id, platId, scheme); return option(v, p.label, p.id === pkgId, label(v)); }).join("")}
    <a class="rev" href="#/release/${rel.tag}">${esc(rel.tag)} · ${rel.commit.slice(0, 8)}</a>
  </div></aside>`;

  const notes = sig.notes.filter(n => matches(n.scope, view));
  let digress;
  if (isBase) {
    digress = `<h2>Digressions from the baseline</h2>
      <p>Each item holds in the cells that its scope names. Every other cell is this page plus the items whose scope matches it.</p>
      ${sig.notes.filter(n => !matches(n.scope, base)).map(n => {
        const t = firstCell(n.scope);
        return noteHtml(sig, n, varsOf(sig, t), false, ` ${scopeChips(n.scope)} <a href="${cellRoute(t)}">Show →</a>`);
      }).join("")}`;
  } else {
    const added = notes.filter(n => !matches(n.scope, base));
    const dropped = sig.notes.filter(n => matches(n.scope, base) && !matches(n.scope, view));
    digress = `<h2>Compared with the baseline</h2>
      <p>The <a href="#/signatures">baseline</a> is ${esc(sig.vars[base.scheme].name)}, ${esc(site.packages.find(p => p.id === base.package).label)}, ${esc(site.platforms.find(p => p.id === base.platform).label)}.</p>
      <h3>Added here</h3>${added.length ? added.map(n => noteLine(sig, n, vars, true)).join("") : "<p>None.</p>"}
      <h3>Baseline items that do not apply here</h3>${dropped.length ? dropped.map(n => noteLine(sig, n, baseVars, false)).join("") : "<p>None.</p>"}`;
  }

  const noProof = sig.notes.find(n => n.id === "no-proof");
  app.innerHTML = `<div class="layout">${aside}<div class="reader">
    ${known ? "" : '<p class="hint">Unknown cell; showing the baseline.</p>'}
    <div class="crumbs">Signature verification › ${esc(name)} › ${esc(pkg.label)} › ${esc(plat.label)}</div>
    <div class="title"><h1>${esc(name)} on ${esc(plat.label)}: ${esc(pkg.label)}</h1>${chip(cell.cell, cell.label)}</div>
    ${isBase ? "<p>This is the baseline. Every other cell is this page plus the digressions listed at the end.</p>" : ""}
    <h2>Trust map</h2>
    ${showMap ? trustMapHtml(sig, edges, vars) : `<div class="stub"><p>${prose(fill(noProof.text, vars))}</p></div>`}
    ${statementsHtml(sig, view, vars)}
    <h2>Assumptions and gaps</h2>
    ${notes.map(n => noteHtml(sig, n, vars, !matches(n.scope, base))).join("")}
    ${digress}
  </div></div>`;
  return showMap ? drawMap(sig, edges, vars, token) : Promise.resolve();
}

function renderVerifier(token) {
  const view = {}, vars = {};
  const edges = effectiveEdges(ver, view);
  app.innerHTML = `<div class="whole">
    <h1>${esc(ver.title)}</h1>
    <div class="stub"><p>${prose(ver.stub.text)}</p>
      <p>${ext(`${GH}${LEANVM}/pull/${ver.stub.pr}`, `#${ver.stub.pr} (head ${ver.stub.head.slice(0, 8)})`)}</p></div>
    <h2>Trust map</h2>
    ${trustMapHtml(ver, edges, vars)}
    ${statementsHtml(ver, view, vars)}
  </div>`;
  return drawMap(ver, edges, vars, token);
}

function covHeader() {
  return `<thead><tr><th></th>${site.platforms.map(p => `<th>${esc(p.label)}</th>`).join("")}</tr></thead>`;
}

function specLinks() {
  return rel.specs.map(s => ext(`${GH}${s.repo}/tree/${s.commit}`, `${esc(s.name)} ${s.commit.slice(0, 7)}`)).join(", ");
}

function renderOverview() {
  app.innerHTML = `<div class="whole">
    <h1>${esc(site.title)}</h1>
    <p>${esc(site.lead)}</p>
    <p class="crumbs">${ext(`${GH}${LEANVM}/releases/tag/${rel.tag}`, `Release ${esc(rel.tag)}`)} ·
      ${ext(`${GH}${LEANVM}/commit/${rel.commit}`, `commit ${rel.commit.slice(0, 8)}`)} · ${esc(rel.date)} ·
      specifications ${specLinks()}</p>
    <div class="claims">${site.claims.map(c => `<div class="claim"><h3>Claim ${c.n}</h3>
      <p><strong>${esc(c.title)}</strong></p><p>${prose(c.text)}</p></div>`).join("")}</div>
    <h2>Signature verification</h2>
    <p>${esc(site.headline)}</p>
    <table class="cov">${covHeader()}<tbody>${site.packages.map(pkg => `<tr><th>${esc(pkg.label)}</th>${site.platforms.map(pl => {
      const v = viewOf(pkg.id, pl.id, "sphincs"), d = site.deliveries[v.delivery];
      return `<td><a class="${d.cell}" href="${cellRoute(v)}">${esc(d.label)}</a></td>`;
    }).join("")}</tr>`).join("")}</tbody></table>
    ${legend(site.cellLegend)}
    <h2>leanVM verifier</h2>
    <table class="cov">${covHeader()}<tbody><tr><th>${esc(ver.matrix.label)}</th>${site.platforms.map(p => {
      const c = ver.matrix.cells[p.id];
      return `<td><a class="${c.status}" href="#/verifier">${esc(c.text)}</a></td>`;
    }).join("")}</tr></tbody></table>
  </div>`;
}

function renderRelease() {
  const coverage = a => a.platforms.map(id => {
    const v = viewOf(a.package, id, "sphincs"), d = site.deliveries[v.delivery];
    const plat = site.platforms.find(p => p.id === id);
    return `<a class="chip ${d.cell}" href="${cellRoute(v)}">${esc(plat.label)}: ${esc(d.label)}</a>`;
  }).join("");
  app.innerHTML = `<div class="whole">
    <h1>Release ${esc(rel.tag)}</h1>
    <dl>
      <dt>Tag</dt><dd>${ext(`${GH}${LEANVM}/releases/tag/${rel.tag}`, esc(rel.tag))}</dd>
      <dt>Commit</dt><dd>${ext(`${GH}${LEANVM}/commit/${rel.commit}`, rel.commit)}</dd>
      <dt>Date</dt><dd>${esc(rel.date)}</dd>
      <dt>Workflow run</dt><dd>${ext(`${GH}${LEANVM}/actions/runs/${rel.run}`, String(rel.run))}</dd>
      <dt>Specifications</dt><dd>${specLinks()}</dd>
      <dt>Proof jobs</dt><dd>${rel.proofJobs.map(jobLink).join("<br/>")}</dd>
    </dl>
    <h2>Channels</h2>
    ${rel.channels.map(c => `<div class="row">${ext(c.url, esc(c.name))}<small>${c.jobs.map(jobLink).join(" · ")}</small></div>`).join("")}
    <h2>Artifacts</h2>
    <table class="arts"><thead><tr><th>Artifact</th><th>Channel</th><th>Coverage</th><th>Built in</th><th>Checked in</th></tr></thead>
    <tbody>${rel.artifacts.map(a => `<tr><td>${esc(a.name)}</td><td>${esc(a.channel)}</td><td>${coverage(a)}</td>
      <td>${a.jobs.map(jobLink).join("")}</td><td>${a.checkedIn.map(jobLink).join("")}</td></tr>`).join("")}</tbody></table>
  </div>`;
}

async function route() {
  const token = ++routeToken;
  const parts = location.hash.slice(1).split("/");
  if (parts[0] === "") parts.shift();
  const [page = "", ...rest] = parts;
  let nav = "", drawn = Promise.resolve();
  if (page === "signatures") { nav = page; drawn = renderEndpoint(rest, token); }
  else if (page === "verifier") { nav = page; drawn = renderVerifier(token); }
  else if (page === "release" && rest[0] === rel.tag) { nav = page; renderRelease(); }
  else renderOverview();
  for (const a of document.querySelectorAll("nav a")) a.classList.toggle("active", a.dataset.nav === nav);
  scrollTo(0, 0);
  await drawn;
}

(async () => {
  try {
    const urls = ["data/site.json", "data/signatures.json", "data/verifier.json", "data/releases/bindings-v0.25.0.json", "generated.json"];
    [site, sig, ver, rel, gen] = await Promise.all(urls.map(async u => {
      const r = await fetch(u);
      if (!r.ok) throw new Error(u);
      return r.json();
    }));
    if (typeof mermaid === "undefined") throw new Error("vendor/mermaid.min.js");
  } catch {
    app.innerHTML = '<div class="whole"><h1>Missing data</h1><p>Run <code>python3 doc/site/formal/build.py</code>, then reload.</p></div>';
    return;
  }
  mermaid.initialize({startOnLoad: false, securityLevel: "loose", theme: "base",
    flowchart: {htmlLabels: true, curve: "basis", nodeSpacing: 40, rankSpacing: 56},
    themeVariables: {fontFamily: "system-ui,sans-serif", fontSize: "14px", primaryColor: "#ffffff",
      primaryBorderColor: "#c9d3db", primaryTextColor: "#19283b", lineColor: "#586b7e",
      clusterBkg: "#f7f9fa", clusterBorder: "#dce3e8", edgeLabelBackground: "#ffffff"}});
  addEventListener("hashchange", route);
  route();
})();

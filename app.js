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
const link = (url, html, cls = "") => `<a href="${esc(url)}"${cls ? ` class="${cls}"` : ""}>${html}</a>`;
const st = (status, text = status) => `<span class="st s-${status}">${esc(text)}</span>`;
const CODE = /_|::|\/|\w\.\w|^-|^check-/;
// Each edge status is a line style; only a gap and work in review get a colour.
const LINE = {
  proved: {c: "#111", w: 2.2, d: ""}, checked: {c: "#111", w: 1.5, d: "7 4"}, trusted: {c: "#111", w: 1.5, d: "1.5 3.5"},
  untrusted: {c: "#9a9a9a", w: 1.3, d: ""}, gap: {c: "#b00000", w: 2.2, d: "7 4"}, pending: {c: "#0645ad", w: 1.6, d: "2 3"},
};
const NOTE_KINDS = [["assumption", "Assumptions"], ["gap", "Known gaps"], ["difference", "Differences"]];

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
const pkgLabel = id => site.packages.find(p => p.id === id).label;
const platLabel = id => site.platforms.find(p => p.id === id).label;
const cellName = v => `${sig.vars[v.scheme].name}, ${pkgLabel(v.package)}, ${platLabel(v.platform)}`;

function source(doc, r, vars) {
  const repo = fill(r.repo || LEANVM, vars), commit = fill(r.commit || doc.commit, vars);
  const path = fill(r.path, vars), decl = fill(r.decl || "", vars);
  return {repo, commit, path, decl, key: key(repo, commit, path, decl)};
}

function refLink(doc, r, vars) {
  const s = source(doc, r, vars), g = gen.refs[s.key];
  const text = `<code>${esc(s.decl || s.path)}</code>`;
  return g ? link(g.url, text) : text;
}

const files = (doc, refs, vars) => refs?.length
  ? `<p class="files">Sources: ${refs.map(r => refLink(doc, r, vars)).join(", ")}.</p>` : "";

const jobLink = name => gen.jobs[name] ? link(gen.jobs[name], esc(name)) : esc(name);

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
    const l = LINE[e.status];
    out.push(`  linkStyle ${i} stroke:${l.c},stroke-width:${l.w}px${l.d ? `,stroke-dasharray:${l.d}` : ""}`);
  });
  return out.join("\n");
}

function sample(status) {
  const l = LINE[status];
  return `<svg width="38" height="8" aria-hidden="true"><line x1="0" y1="4" x2="38" y2="4" stroke="${l.c}" stroke-width="${l.w}"${l.d ? ` stroke-dasharray="${l.d}"` : ""}/></svg>`;
}

function activate(id, scroll) {
  for (const x of app.querySelectorAll(".map g.edgeLabel.active, .edge.active")) x.classList.remove("active");
  app.querySelector(`.map g.edgeLabel[data-edge="${id}"]`)?.classList.add("active");
  const edge = document.getElementById("edge-" + id);
  edge?.classList.add("active");
  if (scroll) edge?.scrollIntoView({block: "nearest", behavior: "smooth"});
}

// The trust map's container, its key and one paragraph group per arrow. drawMap fills the container.
function trustMapHtml(doc, edges, vars) {
  return `<p class="dim">Each arrow is one step from the specification to the verdict that your program receives. Click an arrow's label to read its evidence. <a href="" data-full>Show the map at full size</a>.</p>
    <div class="map"></div>
    <table class="bare">${Object.entries(site.edgeLegend).map(([k, t]) =>
      `<tr><td>${sample(k)}</td><td>${st(k)}</td><td class="dim">${esc(t)}</td></tr>`).join("")}</table>
    <h3>The arrows</h3>
    ${edges.map(e => {
      const [, n, title] = fill(e.label, vars).match(/^(\d+)\.\s*(.*)$/);
      return `<div class="edge" id="edge-${e.id}">
        <p><b>${n}. ${esc(title)}</b> (${st(e.status)}). ${prose(fill(e.what, vars))}</p>
        ${e.evidence ? `<p><i>Evidence.</i> ${prose(fill(e.evidence, vars))}</p>` : ""}
        ${e.close ? `<p><i>To close it.</i> ${prose(fill(e.close, vars))}</p>` : ""}
        ${e.here.map(h => `<p><i>In this cell (${esc(fill(h.title, vars))}).</i> ${prose(fill(h.text, vars))}</p>`).join("")}
        ${files(doc, e.refs, vars)}
      </div>`;
    }).join("")}`;
}

async function drawMap(doc, edges, vars, token) {
  const box = app.querySelector(".map");
  app.querySelector("[data-full]").addEventListener("click", ev => {
    ev.preventDefault();
    const svg = box.querySelector("svg");
    if (!svg) return;
    const full = !svg.style.width;
    svg.style.width = full ? svg.style.maxWidth : "";
    ev.target.textContent = full ? "Fit the map to the page" : "Show the map at full size";
  });
  for (const edge of app.querySelectorAll(".edge")) {
    edge.addEventListener("click", ev => ev.target.closest("a") || activate(edge.id.slice(5), false));
  }
  let svg;
  try {
    ({svg} = await mermaid.render("tm" + (++mapCount), mermaidText(doc, edges, vars)));
  } catch (err) {
    if (token === routeToken) box.innerHTML = `<p class="s-gap">The trust map did not render: ${esc(err.message)}</p>`;
    return;
  }
  if (token !== routeToken) return;
  box.innerHTML = svg;
  for (const g of box.querySelectorAll("g.edgeLabel")) {
    const n = parseInt(g.textContent);
    if (Number.isNaN(n)) continue;
    g.dataset.edge = n;
    g.addEventListener("click", () => activate(String(n), true));
  }
}

function listing(g) {
  let comment = false;
  const rows = g.lines.map((text, i) => {
    const muted = comment || /^\s*(\/-|--)/.test(text);
    if (text.trimStart().startsWith("/-")) comment = true;
    if (text.includes("-/")) comment = false;
    return `<span class="ln">${g.start + i}</span>${muted ? `<span class="cm">${esc(text)}</span>` : esc(text)}`;
  });
  return `<pre class="src">${rows.join("\n")}</pre>`;
}

function statementHtml(doc, s, vars) {
  const src = source(doc, s, vars);
  const where = esc(src.repo === LEANVM ? src.path : `${src.repo}: ${src.path}`);
  const g = gen.statements[src.key], r = gen.refs[src.key];
  const provedBy = s.provedBy ? ` Proved by ${refLink(doc, s.provedBy, vars)}.` : "";
  let h = `<div class="stmt"><p><code class="decl">${esc(src.decl)}</code>`;
  if (s.status === "pending") {
    return h + ` (${st("pending", "in review")}, ${link(`${GH}${LEANVM}/pull/${s.pr}/files`, `#${s.pr}`)}). ${prose(fill(s.gloss, vars))}</p>
      <p class="files"><code>${where}</code></p></div>`;
  }
  h += `. ${prose(fill(s.gloss, vars))}</p>`;
  if (s.text !== false && g) {
    const end = g.start + g.lines.length - 1;
    h += listing(g) + `<p class="files">${link(g.url, `<code>${where}</code>`)}, lines ${g.start} to ${end}.${provedBy}</p>`;
  } else if (r) {
    h += `<p class="files">${link(r.url, `<code>${where}</code>`)}.${provedBy}</p>`;
  }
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

function scopeText(scope) {
  return Object.entries(scope).map(([k, v]) =>
    [].concat(v).map(x => site.scopeLabels[k]?.[x] ?? x).join(" or ")).join(", ") || "every cell";
}

function noteLinks(n) {
  const out = [];
  if (n.issue) out.push(link(`${GH}${LEANVM}/issues/${n.issue}`, `issue #${n.issue}`));
  if (n.url) out.push(link(n.url, esc(n.url.replace(GH, ""))));
  return out.length ? ` See ${out.join(", ")}.` : "";
}

function noteItem(doc, n, vars, extra = "") {
  return `<li id="note-${n.id}"><b>${esc(fill(n.title, vars))}.</b>${extra} ${prose(fill(n.text, vars))}${noteLinks(n)}
    ${n.refs?.length ? `<br/><span class="files">Sources: ${n.refs.map(r => refLink(doc, r, vars)).join(", ")}.</span>` : ""}</li>`;
}

// One line per note, for the comparison with the baseline: the full text is in the lists above.
const noteLine = (n, vars) => `<li><b>${esc(fill(n.title, vars))}</b> (${esc(n.kind)}; applies to ${esc(scopeText(n.scope))}).${noteLinks(n)}</li>`;

function firstCell(scope) {
  for (const s of Object.keys(sig.vars)) for (const p of site.packages) for (const pl of site.platforms) {
    const v = viewOf(p.id, pl.id, s);
    if (matches(scope, v)) return v;
  }
}

function renderEndpoint(parts, token) {
  const b = sig.baseline;
  let [pkgId = b.package, platId = b.platform, scheme = b.scheme] = parts;
  const known = site.packages.some(p => p.id === pkgId) && site.platforms.some(p => p.id === platId) && scheme in sig.vars;
  if (!known) [pkgId, platId, scheme] = [b.package, b.platform, b.scheme];
  const view = viewOf(pkgId, platId, scheme), base = viewOf(b.package, b.platform, b.scheme);
  const isBase = sameCell(view, base);
  const vars = varsOf(sig, view), baseVars = varsOf(sig, base);
  const cell = site.deliveries[view.delivery];
  const edges = effectiveEdges(sig, view);
  const showMap = view.delivery !== "none";
  const pick = (label, options) => `<tr><th>${label}</th><td>${options.map(([v, text, cur]) =>
    cur ? `<b>${esc(text)}</b>` : link(cellRoute(v), esc(text))).join(" ")}</td></tr>`;

  const notes = sig.notes.filter(n => matches(n.scope, view));
  const newHere = n => !isBase && !matches(n.scope, base) ? ' <span class="dim">(not in the baseline)</span>' : "";
  const noteLists = NOTE_KINDS.map(([kind, title]) => {
    const list = notes.filter(n => n.kind === kind);
    return list.length ? `<h3>${title}</h3><ul>${list.map(n => noteItem(sig, n, vars, newHere(n))).join("")}</ul>` : "";
  }).join("");

  let digress;
  if (isBase) {
    digress = `<h2>Digressions from the baseline</h2>
      <p>Each item below holds only in the cells that its scope names. Every other cell is this page plus the items whose scope matches it.</p>
      <div class="wide"><table><thead><tr><th>Item</th><th>Kind</th><th>Applies to</th><th>Example</th></tr></thead><tbody>
      ${sig.notes.filter(n => !matches(n.scope, base)).map(n => {
        const t = firstCell(n.scope);
        return `<tr><td>${esc(fill(n.title, varsOf(sig, t)))}</td><td>${esc(n.kind)}</td><td>${esc(scopeText(n.scope))}</td><td>${link(cellRoute(t), esc(cellName(t)))}</td></tr>`;
      }).join("")}</tbody></table></div>`;
  } else {
    const added = notes.filter(n => !matches(n.scope, base));
    const dropped = sig.notes.filter(n => matches(n.scope, base) && !matches(n.scope, view));
    digress = `<h2>Compared with the baseline</h2>
      <p>The ${link("#/signatures", "baseline")} is ${esc(cellName(base))}.</p>
      <h3>Added here</h3>${added.length ? `<ul>${added.map(n => noteLine(n, vars)).join("")}</ul>` : "<p>None.</p>"}
      <h3>Baseline items that do not apply here</h3>${dropped.length ? `<ul>${dropped.map(n => noteLine(n, baseVars)).join("")}</ul>` : "<p>None.</p>"}`;
  }

  const noProof = sig.notes.find(n => n.id === "no-proof");
  app.innerHTML = `
    ${known ? "" : '<p class="s-gap">Unknown cell; this is the baseline.</p>'}
    <h1>${esc(sig.vars[scheme].name)}: ${esc(pkgLabel(pkgId))} on ${esc(platLabel(platId))}</h1>
    <p>Status: <span class="s-${cell.cell}">${esc(cell.label)}</span>. ${esc(site.cellLegend[cell.cell])}</p>
    ${isBase ? "<p>This is the baseline. Every other cell is this page plus the digressions listed at the end.</p>" : ""}
    <table class="bare pick">
      ${pick("Scheme", Object.entries(sig.vars).map(([s, sv]) => [viewOf(pkgId, platId, s), sv.name, s === scheme]))}
      ${pick("Platform", site.platforms.map(p => [viewOf(pkgId, p.id, scheme), p.label, p.id === platId]))}
      ${pick("Package", site.packages.map(p => [viewOf(p.id, platId, scheme), p.label, p.id === pkgId]))}
    </table>
    <h2>Trust map</h2>
    ${showMap ? trustMapHtml(sig, edges, vars) : `<p class="box">${prose(fill(noProof.text, vars))}</p>`}
    ${statementsHtml(sig, view, vars)}
    <h2>Assumptions and gaps</h2>
    ${noteLists}
    ${digress}`;
  return showMap ? drawMap(sig, edges, vars, token) : Promise.resolve();
}

function renderVerifier(token) {
  const view = {}, vars = {};
  const edges = effectiveEdges(ver, view);
  app.innerHTML = `
    <h1>${esc(ver.title)}</h1>
    <p class="box"><b>In review.</b> ${prose(ver.stub.text)} ${link(`${GH}${LEANVM}/pull/${ver.stub.pr}`, `#${ver.stub.pr} (head <code>${ver.stub.head.slice(0, 8)}</code>)`)}.</p>
    <h2>Trust map</h2>
    ${trustMapHtml(ver, edges, vars)}
    ${statementsHtml(ver, view, vars)}`;
  return drawMap(ver, edges, vars, token);
}

const covHeader = () => `<thead><tr><th></th>${site.platforms.map(p => `<th>${esc(p.label)}</th>`).join("")}</tr></thead>`;
const specLinks = () => rel.specs.map(s => link(`${GH}${s.repo}/tree/${s.commit}`, `${esc(s.name)} at <code>${s.commit.slice(0, 7)}</code>`)).join(" and ");
const releaseLine = () => `Release ${link(`${GH}${LEANVM}/releases/tag/${rel.tag}`, esc(rel.tag))},
  commit ${link(`${GH}${LEANVM}/commit/${rel.commit}`, `<code>${rel.commit.slice(0, 8)}</code>`)}, ${esc(rel.date)}. Specifications: ${specLinks()}.`;

function renderOverview() {
  app.innerHTML = `
    <h1>${esc(site.title)}</h1>
    <p>${esc(site.lead)}</p>
    <p class="dim">${releaseLine()}</p>
    <h2>What is proved</h2>
    <ol>${site.claims.map(c => `<li><b>${esc(c.title)}</b> ${prose(c.text)}</li>`).join("")}</ol>
    <h2>Signature verification, by package</h2>
    <p>${esc(site.headline)} Each entry links to its trust map, statements and assumptions.</p>
    <div class="wide"><table class="cov">${covHeader()}<tbody>${site.packages.map(pkg => `<tr><th>${esc(pkg.label)}</th>${site.platforms.map(pl => {
      const v = viewOf(pkg.id, pl.id, "sphincs"), d = site.deliveries[v.delivery];
      return `<td>${link(cellRoute(v), esc(d.label), `s-${d.cell}`)}</td>`;
    }).join("")}</tr>`).join("")}</tbody></table></div>
    <table class="bare">${Object.entries(site.cellLegend).map(([k, t]) =>
      `<tr><td>${st(k)}</td><td class="dim">${esc(t)}</td></tr>`).join("")}</table>
    <h2>leanVM verifier</h2>
    <div class="wide"><table class="cov">${covHeader()}<tbody><tr><th>${esc(ver.matrix.label)}</th>${site.platforms.map(p => {
      const c = ver.matrix.cells[p.id];
      return `<td>${link("#/verifier", esc(c.text), `s-${c.status}`)}</td>`;
    }).join("")}</tr></tbody></table></div>`;
}

function renderRelease() {
  const coverage = a => a.platforms.map(id => {
    const v = viewOf(a.package, id, "sphincs"), d = site.deliveries[v.delivery];
    return link(cellRoute(v), `${esc(platLabel(id))}: ${esc(d.label)}`, `s-${d.cell}`);
  }).join("<br/>");
  app.innerHTML = `
    <h1>Release ${esc(rel.tag)}</h1>
    <p class="dim">${releaseLine()}</p>
    <table class="bare">
      <tr><th>Tag</th><td>${link(`${GH}${LEANVM}/releases/tag/${rel.tag}`, esc(rel.tag))}</td></tr>
      <tr><th>Commit</th><td>${link(`${GH}${LEANVM}/commit/${rel.commit}`, `<code>${rel.commit}</code>`)}</td></tr>
      <tr><th>Date</th><td>${esc(rel.date)}</td></tr>
      <tr><th>Workflow run</th><td>${link(`${GH}${LEANVM}/actions/runs/${rel.run}`, String(rel.run))}</td></tr>
      <tr><th>Specifications</th><td>${specLinks()}</td></tr>
      <tr><th>Proof jobs</th><td>${rel.proofJobs.map(jobLink).join("<br/>")}</td></tr>
    </table>
    <h2>Channels</h2>
    <div class="wide"><table><thead><tr><th>Channel</th><th>Publish job</th></tr></thead><tbody>
    ${rel.channels.map(c => `<tr><td>${link(c.url, esc(c.name))}</td><td>${c.jobs.map(jobLink).join("<br/>")}</td></tr>`).join("")}
    </tbody></table></div>
    <h2>Artifacts</h2>
    <p>Each coverage entry links to the page of its cell. "Checked in" lists the jobs that ran the Lean checker on the artifact.</p>
    <div class="breakout"><table class="arts"><thead><tr><th>Artifact</th><th>Channel</th><th>Coverage</th><th>Built in</th><th>Checked in</th></tr></thead>
    <tbody>${rel.artifacts.map(a => `<tr><td>${esc(a.name)}</td><td>${esc(a.channel)}</td><td>${coverage(a)}</td>
      <td>${a.jobs.map(jobLink).join("<br/>")}</td><td>${a.checkedIn.map(jobLink).join("<br/>") || '<span class="dim">none</span>'}</td></tr>`).join("")}</tbody></table></div>`;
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
    app.innerHTML = "<h1>Missing data</h1><p>Run <code>python3 doc/site/formal/build.py</code>, then reload.</p>";
    return;
  }
  const font = getComputedStyle(document.documentElement).fontFamily;
  mermaid.initialize({startOnLoad: false, securityLevel: "loose", theme: "base",
    flowchart: {htmlLabels: true, curve: "linear", nodeSpacing: 34, rankSpacing: 50, padding: 10},
    themeVariables: {fontFamily: font, fontSize: "14px", primaryColor: "#ffffff", primaryBorderColor: "#111111",
      primaryTextColor: "#111111", lineColor: "#111111", clusterBkg: "#ffffff", clusterBorder: "#9a9a9a",
      titleColor: "#5f5f5f", edgeLabelBackground: "#ffffff"}});
  addEventListener("hashchange", route);
  route();
})();

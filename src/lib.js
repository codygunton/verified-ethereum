// The site's model: every view is computed from data/*.json and generated.json (written by build.py).
// A note or a statement appears wherever its scope matches the selected cell.
import site from "../data/site.json";
import sig from "../data/signatures.json";
import ver from "../data/verifier.json";
import rel from "../data/releases/bindings-v0.25.0.json";
import gen from "../generated.json";

export {site, sig, ver, rel, gen};

export const LEANVM = "leanEthereum/leanVM";
export const GH = "https://github.com/";

// Each edge status is a colour and a line style, so the map reads without colour too.
export const LINE = {
  proved: {c: "#248a3d", w: 2.4, d: ""},
  checked: {c: "#c45500", w: 1.8, d: "7 4"},
  trusted: {c: "#8944ab", w: 1.8, d: "1.5 4"},
  untrusted: {c: "#a1a1a6", w: 1.4, d: ""},
  gap: {c: "#e30000", w: 2.4, d: "7 4"},
  pending: {c: "#0071e3", w: 1.8, d: "2 3"},
};

export const NOTE_KINDS = [["assumption", "Assumptions"], ["gap", "Known gaps"], ["difference", "Differences"]];

export const fill = (s, vars) => String(s).replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m));

export function matches(scope, view) {
  return Object.entries(scope || {}).every(([k, v]) => (Array.isArray(v) ? v.includes(view[k]) : view[k] === v));
}

export function viewOf(packageId, platformId, scheme) {
  const pkg = site.packages.find(p => p.id === packageId);
  const plat = site.platforms.find(p => p.id === platformId);
  const delivery = plat.os !== "linux" ? "none" : pkg.byPlatform?.[plat.id] ?? pkg.linux;
  return {scheme, package: pkg.id, platform: plat.id, arch: plat.arch, os: plat.os, delivery, wrapper: pkg.wrapper};
}

export const cellRoute = v => `#/signatures/${v.package}/${v.platform}/${v.scheme}`;
export const sameCell = (a, b) => a.package === b.package && a.platform === b.platform && a.scheme === b.scheme;
export const varsOf = (doc, v) => ({...doc.vars[v.scheme], ...doc.archVars[v.arch], ...doc.pairVars[`${v.scheme}/${v.arch}`]});
export const pkgLabel = id => site.packages.find(p => p.id === id).label;
export const platLabel = id => site.platforms.find(p => p.id === id).label;
export const cellName = v => `${sig.vars[v.scheme].name}, ${pkgLabel(v.package)}, ${platLabel(v.platform)}`;

export function source(doc, r, vars) {
  const repo = fill(r.repo || LEANVM, vars), commit = fill(r.commit || doc.commit, vars);
  const path = fill(r.path, vars), decl = fill(r.decl || "", vars);
  return {repo, commit, path, decl, key: `${repo}@${commit}:${path}#${decl}`};
}

// The data's edges with each matching note's override applied, in file order.
export function effectiveEdges(doc, view) {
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

export function mermaidText(doc, edges, vars) {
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

export function scopeText(scope) {
  return Object.entries(scope).map(([k, v]) =>
    [].concat(v).map(x => site.scopeLabels[k]?.[x] ?? x).join(" or ")).join(", ") || "every cell";
}

export function firstCell(scope) {
  for (const s of Object.keys(sig.vars)) for (const p of site.packages) for (const pl of site.platforms) {
    const v = viewOf(p.id, pl.id, s);
    if (matches(scope, v)) return v;
  }
}

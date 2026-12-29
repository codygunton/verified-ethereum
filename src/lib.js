// The site's model: every view is computed from data/*.json and generated.json (written by build.py).
// A note or a statement appears wherever its scope matches the selected cell.
import site from "../data/site.json";
import sig from "../data/signatures.json";
import xmss from "../data/pipelines/xmss-verifier.json";
import ver from "../data/verifier.json";
import gen from "../generated.json";
const rel = gen.release;

export {site, sig, xmss, ver, rel, gen};

export const LEANVM = "leanEthereum/leanVM";
export const GH = "https://github.com/";
export const names = {sphincs: "leanSPHINCS", xmss: "leanXMSS", vm: "leanVM"};

// Each edge status is a colour and a line style, so the map reads without colour too.
export const LINE = {
  proved: {c: "#176450", w: 2.4, d: ""},
  checked: {c: "#89590f", w: 1.8, d: "7 4"},
  trusted: {c: "#625283", w: 1.8, d: "1.5 4"},
  untrusted: {c: "#52625d", w: 1.4, d: ""},
  gap: {c: "#a0381e", w: 2.4, d: "7 4"},
  pending: {c: "#305777", w: 1.8, d: "2 3"},
};

export const NOTE_KINDS = [["assumption", "Assumptions"], ["gap", "Known gaps"], ["difference", "Differences"]];

export const fill = (s, vars) => String(s).replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m));

export function matches(scope, view) {
  return Object.entries(scope || {}).every(([k, v]) => (Array.isArray(v) ? v.includes(view[k]) : view[k] === v));
}

export const signatureDoc = scheme => scheme === "xmss" ? xmss : sig;
export const packagesOf = scheme => signatureDoc(scheme).packages ?? site.packages;

export function viewOf(packageId, platformId, scheme) {
  const pkg = packagesOf(scheme).find(p => p.id === packageId);
  const plat = site.platforms.find(p => p.id === platformId);
  const delivery = plat.os !== "linux" ? "none" : pkg.byPlatform?.[plat.id] ?? pkg.linux;
  return {scheme, package: pkg.id, platform: plat.id, arch: plat.arch, os: plat.os, delivery, wrapper: pkg.wrapper};
}

export const cellRoute = (v, tab = "trust") => `#/${v.scheme}/verifier/${tab}/${v.package}/${v.platform}`;
export const sameCell = (a, b) => a.package === b.package && a.platform === b.platform && a.scheme === b.scheme;
export const varsOf = (doc, v) => ({...doc.vars[v.scheme], ...doc.archVars[v.arch], ...doc.pairVars[`${v.scheme}/${v.arch}`]});
export const pkgLabel = (id, scheme) => packagesOf(scheme).find(p => p.id === id).label;
export const platLabel = id => site.platforms.find(p => p.id === id).label;
export const cellName = v => `${names[v.scheme]}, ${pkgLabel(v.package, v.scheme)}, ${platLabel(v.platform)}`;

export function source(doc, r, vars) {
  const repo = fill(r.repo || doc.repo || LEANVM, vars), commit = fill(r.commit || doc.commit, vars);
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
      if (n.refs) e.refs = [...(e.refs || []), ...n.refs];
    }
  }
  return edges;
}

export function mermaidText(doc, edges, vars) {
  const q = s => fill(s, vars).replaceAll('"', "#quot;");
  const out = ["flowchart TD"];
  for (const c of doc.clusters) {
    const title = c.title || site.claimTitles[c.claim];
    if (title) out.push(`  subgraph ${c.id}["${q(title)}"]`);
    for (const n of c.nodes) out.push(`    ${n}["${q(doc.nodes[n])}"]`);
    if (title) out.push("  end");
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

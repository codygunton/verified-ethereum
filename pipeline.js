import {gen, site, sig, ver, source, effectiveEdges, viewOf, varsOf, fill, mermaidText, LINE} from './src/lib.js';
export {default} from 'mermaid';

function append(parent, tag, text, className) {
  const el = document.createElement(tag);
  el.textContent = text;
  if (className) el.className = className;
  parent.append(el);
  return el;
}

function model(params) {
  const scheme = params.get('scheme'), role = params.get('role');
  if (role === 'verifier') {
    const doc = scheme === 'vm' ? ver : sig;
    const view = doc === ver ? {} : viewOf(params.get('package'), params.get('platform'), scheme);
    return {doc, edges: effectiveEdges(doc, view), vars: doc === ver ? {} : varsOf(doc, view)};
  }
  const page = gen.pages[scheme][role];
  const nodes = {N0: 'Starting assumptions'};
  const edges = page.steps.map((s, i) => {
    nodes[`N${i+1}`] = s.label;
    return {...s, from: `N${i}`, to: `N${i+1}`, label: `${i+1}. ${s.status}`, here: []};
  });
  return {doc: {nodes, clusters: [{nodes: Object.keys(nodes)}]}, edges, vars:{}};
}

// The original, unparameterized document is the leanSPHINCS assembly pipeline.
export function configure() {
  const params = new URLSearchParams(location.search);
  const heading = document.querySelector('.pane-left h1');
  if (window.top === window) {
    const link = document.createElement('a');
    link.href = './last-update.txt';
    link.textContent = `Last update ${gen.update.date} · ${gen.update.commit.slice(0, 8)} · View diff`;
    const s = params.get('scheme') || 'sphincs';
    const page = gen.pages[s]?.[params.get('role')];
    const pin = page?.statements[0] || {repo: 'leanEthereum/leanVM', commit: gen.release.commit};
    const revision = document.createElement('a');
    revision.href = `https://github.com/${pin.repo}/commit/${pin.commit}`;
    revision.textContent = `${pin.repo} · ${pin.commit.slice(0, 8)}`;
    heading.after(revision, link);
  }
  if (!params.has('scheme')) return;
  if (window.top === window) {
    const draft = document.createElement('strong');
    draft.textContent = 'Draft';
    draft.className = 'draft';
    heading.before(draft);
  }
  const {doc, edges, vars} = model(params);
  document.title = heading.textContent = `${sig.vars[params.get('scheme')]?.name || 'leanVM'} · ${params.get('role')} pipeline`;
  document.querySelector('.pane-left > p').textContent = 'Select an arrow for its evidence. Drag to pan or scroll to zoom.';
  const legend = document.querySelector('.legend-bar');
  legend.replaceChildren();
  for (const status of new Set(edges.map(e => e.status))) {
    const item = append(legend, 'strong', status);
    item.style.color = LINE[status].c;
    item.title = site.edgeLegend[status];
  }
  const pane = document.querySelector('.pane-right');
  const head = pane.querySelector('.pane-right-head');
  head.querySelector('h2').textContent = 'Evidence by step';
  head.querySelector('p').textContent = 'Select a step to focus its arrow.';
  pane.replaceChildren(head);
  const arrows = {};
  edges.forEach((e, i) => {
    for (const node of [e.from, e.to]) (arrows[node] ??= []).push(i+1);
    const card = append(pane, 'div', '', 'step-card');
    card.id = `step-${i+1}`;
    card.dataset.step = i+1;
    card.dataset.role = e.status;
    card.style.borderLeftColor = LINE[e.status].c;
    const label = doc.clusters[0].claim ? fill(e.label, vars) : `${i+1}. ${doc.nodes[e.to]}`;
    append(card, 'p', `${label} · ${e.status}`, 'step-title');
    for (const h of e.here) append(card, 'p', fill(h.text, vars));
    append(card, 'p', (e.here.length ? 'Baseline: ' : '') + fill(e.what, vars));
    for (const text of [e.evidence, e.close]) if (text) append(card, 'p', fill(text, vars));
    for (const ref of e.refs || []) {
      const s = source(doc, ref, vars);
      const a = append(card, 'a', `${s.decl || s.path} ↗ `);
      a.href = gen.refs[s.key].url;
      a.target = '_blank';
      a.rel = 'noopener';
    }
  });
  document.getElementById('pipeline-diagram').textContent = mermaidText(doc, edges, vars);
  return arrows;
}

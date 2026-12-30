import {gen, site, ver, source, effectiveEdges, viewOf, varsOf, fill, mermaidText, signatureDoc, names} from './src/lib.js';
export {default} from 'mermaid';

const edgeRole = status => status === 'checked' || status === 'trusted' ? 'unproven' : status;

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
    const doc = scheme === 'vm' ? ver : signatureDoc(scheme);
    const view = doc === ver ? {} : viewOf(params.get('package') ?? doc.baseline.package,
      params.get('platform') ?? doc.baseline.platform, scheme);
    return {doc, edges: effectiveEdges(doc, view), vars: doc === ver ? {} : varsOf(doc, view)};
  }
  const page = gen.pages[scheme][role];
  const nodes = {}, ids = new Map();
  function node(label) {
    if (!ids.has(label)) {
      const id = `N${ids.size}`;
      ids.set(label, id);
      nodes[id] = label;
    }
    return ids.get(label);
  }
  const edges = page.steps.map((s, i) => {
    const from = node(s.from ?? page.steps[i-1]?.label ?? 'Starting assumptions');
    const to = node(s.to ?? s.label);
    return {...s, from, to, label: `${i+1}. ${s.from ? s.label : edgeRole(s.status)}`, title: s.label, here: []};
  });
  return {doc: {nodes, clusters: [{nodes: Object.keys(nodes)}]}, edges, vars:{}};
}

export function decorateGraph(svg, paths, labels, cards) {
  const legend = document.querySelector('.legend-bar');
  const swatch = document.getElementById('legend-swatch');
  const roles = Array.from(cards, card => {
    const role = edgeRole(card.dataset.role);
    card.dataset.role = role;
    return role;
  });
  const markers = new Set();
  paths.forEach((path, i) => {
    const role = roles[i];
    path.dataset.role = role;
    const id = path.getAttribute('marker-end')?.match(/#([^)]*)\)$/)?.[1];
    const marker = id && svg.getElementById(id);
    if (!marker) return;
    const key = `${id}-${role}`;
    if (!markers.has(key)) {
      const copy = marker.cloneNode(true);
      copy.id = key;
      copy.dataset.role = role;
      marker.after(copy);
      markers.add(key);
    }
    path.setAttribute('marker-end', `url(#${key})`);
  });
  labels.forEach((label, i) => {
    const step = Number(label.textContent.trim().match(/^(\d+)\./)?.[1] ?? i + 1);
    label.dataset.role = roles[step - 1];
  });
  legend.replaceChildren();
  for (const [role, description] of Object.entries(site.edgeLegend)) {
    if (!roles.includes(role)) continue;
    const item = append(legend, 'span', '', 'legend-item');
    item.dataset.role = role;
    item.title = description;
    item.append(swatch.content.cloneNode(true));
    append(item, 'strong', role);
  }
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
    const pin = s === 'xmss' && params.get('role') === 'verifier' ? signatureDoc(s) :
      page?.statements[0] || {repo: 'leanEthereum/leanVM', commit: gen.release.commit};
    const revision = document.createElement('a');
    revision.href = `https://github.com/${pin.repo}/commit/${pin.commit}`;
    revision.textContent = `${pin.repo} · ${pin.commit.slice(0, 8)}`;
    heading.after(revision, link);
  }
  if (!params.has('scheme')) return;
  if (window.top === window && site.drafts.includes(`${params.get('scheme')}/${params.get('role')}`)) {
    const draft = document.createElement('strong');
    draft.textContent = 'Draft';
    draft.className = 'draft';
    heading.before(draft);
  }
  const {doc, edges, vars} = model(params);
  document.title = heading.textContent = `${names[params.get('scheme')]} · ${params.get('role')} pipeline`;
  document.querySelector('.pane-left > p').textContent = 'Select an arrow for its evidence. Drag to pan or scroll to zoom.';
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
    const label = e.title ? `${i+1}. ${e.title}` : fill(e.label, vars);
    const title = append(card, 'p', label, 'step-title');
    append(title, 'span', edgeRole(e.status), 'step-status');
    const list = append(card, 'ul', '');
    function link(parent, ref, text) {
      const s = source(doc, ref, vars);
      const a = append(parent, 'a', text ?? `${s.decl || s.path} · ${s.commit.slice(0, 8)}`);
      a.title = `${s.repo}/${s.path}`;
      a.href = gen.refs[s.key].url;
      a.target = '_blank';
      a.rel = 'noopener';
    }
    function detail(prefix, text, refs) {
      const li = append(list, 'li', '');
      if (prefix) append(li, 'strong', `${prefix}: `);
      const prose = fill(text, vars);
      let offset = 0;
      if (doc.inlineRefs) {
        for (const match of prose.matchAll(/\[([^\]]+)\]\[(\d+)\]/g)) {
          li.append(prose.slice(offset, match.index));
          link(li, refs[Number(match[2]) - 1], match[1]);
          offset = match.index + match[0].length;
        }
      }
      li.append(prose.slice(offset));
    }
    const notes = () => {
      for (const h of e.here) detail(fill(h.title, vars), h.text, h.refs);
    };
    if (!doc.inlineRefs) notes();
    detail(doc.inlineRefs ? 'Claim' : e.here.length ? 'Baseline' : '', e.what, e.refs);
    if (e.evidence) detail('Evidence', e.evidence, e.refs);
    if (doc.inlineRefs) notes();
    if (e.close) detail('What remains', e.close, e.refs);
    if (!doc.inlineRefs) {
      for (const ref of e.refs || []) link(card, ref);
      for (const h of e.here) for (const ref of h.refs) link(card, ref);
    }
  });
  document.getElementById('pipeline-diagram').textContent = mermaidText(doc, edges, vars);
  return arrows;
}

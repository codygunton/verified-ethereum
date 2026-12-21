import {useRef, useState} from 'react';
import {GH, LEANVM, gen, rel, site, ver, source} from './lib.js';

export const names = {sphincs: 'leanSPHINCS', xmss: 'leanXMSS', vm: 'leanVM'};
const labels = {protocol: 'Protocol', prover: 'Prover', verifier: 'Verifier', contract: 'Smart Contract', guest: 'Guest Program'};
const {consumer, dependency, artifact, stages, refs, jobs} = gen.production;

function Revision({pin}) {
  return <a href={`${GH}${pin.repo}/commit/${pin.commit}`}><code>{pin.commit.slice(0, 8)}</code></a>;
}

export function Update() {
  return <footer className="footer"><div className="wrap">
    <a href="#/">Verified Ethereum</a>
    <a href={`${import.meta.env.BASE_URL}last-update.txt`}>Last update {gen.update.date} · {gen.update.commit.slice(0, 8)} · View diff</a>
  </div></footer>;
}

const directory = {
  Components: Object.entries(names).map(([key, name]) => ({
    name, links: ['protocol', 'prover', 'verifier', key === 'vm' ? 'guest' : 'contract']
      .map(role => ({label: labels[role], href: `#/${key}/${role}`})),
  })),
  Artifacts: ['Consensus', 'Execution'].map(layer => ({
    name: layer, links: Object.entries(gen.clients).filter(([, client]) => client.layer === layer)
      .map(([id, client]) => ({label: client.name, href: `#/artifacts/${id}`})),
  })),
};

function Links({section}) {
  return directory[section].map(({name, links}) =>
    <div className="index-row" key={name}>
      <h3>{name}</h3>
      <div className="index-links">{links.map(({href, label}) => <a key={href} href={href}>{label}</a>)}</div>
    </div>);
}

export function GlobalNav() {
  return <nav className="gnav" aria-label="Site"><div className="gnav-inner">
    <a className="brand" href="#/">Verified <em>Ethereum</em></a>
    <div className="gnav-links">
      {Object.keys(directory).map(section => <div key={section}>
        <button popoverTarget={section}>{section}</button>
        <div popover="auto" id={section} className="dropdown" onClick={event => {
          if (event.target.closest('a')) event.currentTarget.hidePopover();
        }}><Links section={section}/></div>
      </div>)}
    </div>
  </div></nav>;
}

export function Directory() {
  return <div className="wrap directory">
    <header><h1>Verified <em>Ethereum</em></h1>
      <p>What do the proofs cover, and which clients use the verified code?</p></header>
    {Object.keys(directory).map(section =>
      <section key={section}><h2>{section}</h2><Links section={section}/></section>)}
  </div>;
}

export function DocumentHeader({scheme, role, tab, parts, page}) {
  const spec = gen.specs[scheme], protocol = role === 'protocol', vm = scheme === 'vm';
  const pin = protocol ? spec : role === 'contract' ? page.statements[0] : {repo: LEANVM, commit: rel.commit};
  const description = page?.description || (vm ? ver.stub.text : 'Select a package and platform to see which verifier runs and what the proof covers.');
  const suffix = role === 'verifier' && !vm && parts.length ? '/' + parts.join('/') : '';
  return <header className="wrap document">
    <p className="eyebrow"><a href="#/">Components</a> / <a href={`#/${scheme}/protocol`}>{names[scheme]}</a>
      {site.drafts.includes(`${scheme}/${role}`) && <span className="draft">Draft</span>}</p>
    <h1>{names[scheme]} <em>{labels[role]}</em></h1>
    {!protocol && <p className="lede">{description}</p>}
    <div className="pins">
      {protocol ? <><a href={`${GH}${spec.repo}/blob/${spec.commit}/${vm ? 'doc/leanvm/main.tex' : 'formal/README.md'}`}>{vm ? 'Literate specification' : 'Scheme guide'}</a>
        <a href={`${GH}${spec.repo}/blob/${spec.commit}/${vm ? 'formal/Spec/LeanVm.lean' : spec.sections[0].formal}`}>Formal specification</a></>
        : pin.repo === LEANVM ? <a href={`#/release/${rel.tag}`}>{rel.tag}</a>
        : <a href={`${GH}${pin.repo}/tree/${pin.commit}`}>{pin.repo}</a>}
      <Revision pin={pin}/>
      {(role === 'prover' || role === 'contract') && !vm && <span>Scheme <Revision pin={spec}/></span>}
      {role === 'verifier' && vm && <><a href={`${GH}${LEANVM}/pull/${ver.stub.pr}`}>Proposal #{ver.stub.pr}</a>
        <Revision pin={{repo: LEANVM, commit: ver.stub.head}}/></>}
    </div>
    <nav className="tabs" aria-label="Views">{[protocol ? 'spec' : 'trust', 'theorems'].map(id =>
      <a key={id} aria-current={tab === id ? 'page' : undefined} href={`#/${scheme}/${role}/${id}${suffix}`}>
        {id === 'spec' ? 'Spec viewer' : id === 'trust' ? 'Trust' : protocol ? 'Theorem viewer' : 'Theorems'}
      </a>)}</nav>
  </header>;
}

function LineComparison({section, lean}) {
  const [selection, select] = useState(null);
  const panes = useRef({});
  const other = side => side === 'Python' ? 'Lean' : 'Python';

  function reveal(side, n) {
    const pane = panes.current[side];
    const row = pane.querySelector(`[data-number="${n}"]`);
    pane.scrollTop = row.offsetTop - (pane.clientHeight - row.offsetHeight) / 2;
  }

  function choose(side, n) {
    if (selection?.side === side && selection.n === n) return select(null);
    const targets = section.links[side][n];
    select({side, n, targets});
    if (Array.isArray(targets)) reveal(other(side), targets[0]);
  }

  function pane(side, file, excerpt) {
    const links = section.links[side];
    const excerpts = excerpt.extra ? [excerpt, excerpt.extra] : [excerpt];
    return <article>
      <header><strong>{side}</strong><a href={excerpt.url}>{file}</a></header>
      <div className="line-pane" ref={el => { panes.current[side] = el; }}>
        {excerpts.map(part => <div key={part.start}>
          {part !== excerpt && <a className="omission" href={part.url}>… Continue at line {part.start}</a>}
          {part.lines.map((text, i) => {
            const n = part.start + i;
            if (!text.trim()) return <br key={n}/>;
            const active = selection?.side === side && selection.n === n;
            const related = selection?.side !== side && Array.isArray(selection?.targets) && selection.targets.includes(n);
            const hint = Array.isArray(links[n]) ? `${other(side)} ${links[n].join(', ')}` : links[n];
            return <button key={n} type="button" data-number={n} aria-pressed={active} title={hint}
              className={related ? 'related' : ''} onClick={() => choose(side, n)}>
              <span>{n}</span><code>{text}</code>
            </button>;
          })}
        </div>)}
      </div>
    </article>;
  }

  return <div className="comparison">
    <p>{section.summary}</p>
    <div className="mapping" aria-live="polite">
      {!selection ? 'Select a line on either side to highlight related lines. These links are a reading aid, not a proof.' : <>
        <strong>{selection.side} {selection.n}</strong> →
        {Array.isArray(selection.targets) ? <>{other(selection.side)} {selection.targets.map(n =>
          <button key={n} onClick={() => reveal(other(selection.side), n)}>{n}</button>)}</> : selection.targets}
        <button className="clear" onClick={() => select(null)}>Clear</button>
      </>}
    </div>
    <div className="code-pair">{pane('Python', section.path, section)}{pane('Lean', section.formal, lean)}</div>
  </div>;
}

export function SpecViewer({scheme, selected, Listing}) {
  const spec = gen.specs[scheme], {sections} = spec;
  const current = sections.find(s => s.decl === selected) || sections[0];
  const lean = gen.statements[source(spec, {...spec, path: current.formal, decl: current.decl}, {}).key];
  return <section className={`wrap spec${current.links ? ' xwide' : ''}`}>
    <nav aria-label="Specification correspondences">{sections.map((s, i) => <a key={s.decl} aria-current={current === s ? 'page' : undefined}
      href={`#/${scheme}/protocol/spec/${s.decl}`}><span className="num">0{i+1}</span> {s.title}</a>)}</nav>
    {current.links ? <LineComparison key={current.decl} section={current} lean={lean}/> : <div className="pair">
      <article><p className="eyebrow">Literate specification</p>
        <h2>{current.title}</h2><p>{current.summary}</p>
        {!/[\\$]/.test(current.lines[0]) && <blockquote>{current.lines[0]}</blockquote>}
        <p className="sources"><a href={current.url}>{current.path} : {current.start}</a></p>
        <details><summary>Original TeX</summary><Listing g={current}/></details>
      </article>
      <article><p className="eyebrow">Formal specification / Lean</p>
        <h3><a href={lean.url}><code>{current.decl}</code></a></h3><Listing g={lean}/>
      </article>
    </div>}
  </section>;
}

function Definition({label, children}) {
  const id = label.replaceAll(' ', '-');
  const [hidden, hide] = useState(false);
  return <th scope="col">
    <button className="definition" aria-describedby={id} onFocus={() => hide(false)}
      onMouseEnter={() => hide(false)} onClick={e => { hide(false); e.currentTarget.focus(); }}
      onKeyDown={e => { if (e.key === 'Escape') hide(true); }}>
      {label} <span aria-hidden="true">i</span>
    </button>
    <span role="tooltip" id={id} hidden={hidden}>{children}</span>
  </th>;
}

function Status({value, href}) {
  return <td><a href={href} className="result" data-value={value}>{value}</a></td>;
}

export function Product({id, revision}) {
  const client = gen.clients[id];
  const releases = client.snapshots.filter(s => s.kind === 'Release');
  const branches = client.snapshots.filter(s => s.kind === 'Development');
  const selected = revision ? client.snapshots.find(s => s.commit === revision) : releases[0];
  const integrations = branches.filter(s => s.rows.some(r => r.integrated === 'Yes'));
  if (!selected) return <div className="wrap document"><p>No record for that revision. <a href={`#/artifacts/${id}`}>View the release</a></p></div>;
  const development = selected.kind === 'Development';
  return <article className="wrap client">
    <header className="document">
      <p className="eyebrow"><a href="#/">Artifacts</a> / {client.layer}
        {selected.rows.some(r => [r.integrated, r.verified].includes('Unknown')) && <span className="draft">Draft</span>}</p>
      <h1>{client.name}</h1>
      <a className="repo" href={`${GH}${client.repo}`}>GitHub · {client.repo}</a>
      <nav className="tabs" aria-label="Client revisions">
        {releases.map(s => <a key={s.commit} href={`#/artifacts/${id}/${s.commit}`} aria-current={s === selected ? 'page' : undefined}>
          Release · {s.label}
        </a>)}
        {branches.length > 0 && <select aria-label="Development revision"
          value={development ? selected.commit : ''} onChange={e => { location.hash = `/artifacts/${id}/${e.target.value}`; }}>
          <option value="" disabled>Development ({branches.length})</option>
          {branches.map(s => <option key={s.commit} value={s.commit}>Development · {s.label}</option>)}
        </select>}
      </nav>
    </header>
    <div className="revision">
      <a href={selected.url}>{development ? 'Development source' : 'GitHub release'}</a>
      <Revision pin={{repo: selected.repo || client.repo, commit: selected.commit}}/>
    </div>
    <table className="integration">
      <thead><tr><th scope="col">Component</th>
        <Definition label="Integrated">Does the client call a library function that a formal proof covers?</Definition>
        <Definition label="Verified integration">Did the build check that the final binary contains the verified assembly?</Definition>
      </tr></thead>
      <tbody>{selected.rows.map(row => {
        const [scheme, role] = row.component.split(' ');
        const key = Object.keys(names).find(k => names[k] === scheme);
        const route = role === 'Signer' ? 'prover' : role?.toLowerCase();
        return <tr key={row.component}>
          <th scope="row"><span>{key && ['prover', 'verifier'].includes(route)
            ? <a href={`#/${key}/${route}`}>{row.component}</a> : row.component}</span>
            <p>{row.detail}</p></th>
          <Status value={row.integrated} href={row.source}/>
          <Status value={row.verified} href={row.check}/>
        </tr>;
      })}</tbody>
    </table>
    <p className="caption">Each result links to evidence for this revision. “No” applies to the code path we checked. “Unknown” means the evidence is incomplete.</p>
    {!development && integrations.length > 0 &&
      <aside className="branch-links">
        <h3>Verified functions on development branches</h3>
        {integrations.map(s =>
          <a key={s.commit} href={`#/artifacts/${id}/${s.commit}`}>{s.label}</a>)}
      </aside>}
    <section className="scope"><h3>What we checked</h3>
      <p>{selected.note}</p>
    </section>
    {client.repo === consumer.repo && selected.commit === consumer.commit &&
      <details className="trace"><summary>Package and binary evidence</summary><PackageTrace/></details>}
  </article>;
}

function PackageTrace() {
  const rows = [stages[0], {stage:'call', evidence:consumer.what}, {stage:'artifact', evidence:artifact.note}, ...stages.slice(1)];
  const titles = {manifest:'Package pin', call:'Protocol verifier', artifact:'Linux x86-64 library',
    tested:'Client test suite', proof:'Linked binary check', distributed:`In ${consumer.name} ${consumer.release}`};
  return <div>
    <div className="pins"><a href={consumer.pr}>Integration pull request</a>
      <a href={dependency.url}>{dependency.package} {dependency.version}</a>
      <a href={`${GH}${LEANVM}/releases/tag/${dependency.tag}`}>{dependency.tag}</a>
      <Revision pin={{...dependency, repo: LEANVM}}/></div>
    {rows.map(({stage, status, evidence}) => <section className="evidence" key={stage}>
      <h3>{titles[stage]}{status && <span className={`chip c-${status === 'no' ? 'gap' : 'checked'}`}>{status}</span>}</h3>
      <div><p>{evidence}</p>
        {stage === 'artifact' && <p><code>{artifact.path}</code><br/>SHA-256 <code>{artifact.sha256}</code></p>}
        {stage === 'manifest' && <p>SHA-256 <code>{dependency.nupkgSha256}</code></p>}
        {stage === 'distributed' && <a href={`${GH}${consumer.repo}/releases/tag/${consumer.release}`}>{consumer.name} {consumer.release}</a>}
        {stage === 'proof' && <a href={`${GH}${LEANVM}/actions/runs/${dependency.run}`}>Release run {dependency.run}</a>}
        <p className="sources">{[...refs,...jobs].filter(r => r.stage === stage).map(r =>
          <a key={r.url} href={r.url}>{r.name || `${r.path.split('/').pop()}:${r.line}`}</a>)}</p>
      </div></section>)}
  </div>;
}

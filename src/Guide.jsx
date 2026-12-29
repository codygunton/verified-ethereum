import {useRef, useState} from 'react';
import roadmap from '../data/forks.json';
import contracts from '../data/contracts.json';
import assurance from '../data/assurance.json';
import orbitElf from '../data/orbit-elf.json';
import {GH, LEANVM, gen, site, source} from './lib.js';

export const names = {sphincs: 'leanSPHINCS', xmss: 'leanXMSS', vm: 'leanVM'};
export {contracts};
const labels = {protocol: 'Protocol', prover: 'Prover', verifier: 'Verifier', contract: 'Smart Contract', guest: 'Guest Program'};
const orbitElfRoute = '#/artifacts/orbit-devnet-1';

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
  Components: [...Object.entries(names).map(([key, name]) => ({
    name, links: ['protocol', 'prover', 'verifier', key === 'vm' ? 'guest' : 'contract']
      .map(role => ({label: labels[role], href: `#/${key}/${role}`,
        evidence: site.overview[key === 'vm' ? 'vm' : 'signatures'][role]})),
  })), {
    name: 'Smart Contracts', links: Object.entries(contracts).map(([id, contract]) =>
      ({label: contract.name, href: `#/contracts/${id}`})),
  }],
  Artifacts: [...['Consensus', 'Execution'].map(layer => ({
    name: layer, links: Object.entries(gen.clients).filter(([, client]) => client.layer === layer)
      .map(([id, client]) => ({label: client.name, href: `#/artifacts/${id}`})),
  })), {
    name: 'Library', links: Object.entries(gen.libraries).map(([id, library]) =>
      ({label: library.name, href: `#/artifacts/${id}`})),
  }, {
    name: 'Devnet checks', links: [{label: 'Orbit devnet-1 linked code', href: orbitElfRoute}],
  }],
};

const levels = {proved: 'Proved', partial: 'Partial proof', tested: 'Proof gap'};

function Links({section, overview = false}) {
  return directory[section].map(({name, links}) =>
    <div className="index-row" key={name}>
      <h3>{name}</h3>
      <div className="index-links">{links.map(({href, label, evidence}) => {
        if (!overview || !evidence) return <a key={href} href={href}>{label}</a>;
        const [level, scope] = evidence;
        return <a className="milestone" data-level={level} key={href} href={href}
          aria-label={`${label}: ${levels[level]}, ${scope}`}>
          {label}<span>{scope}</span>
        </a>;
      })}</div>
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

const forkcast = 'https://forkcast.org/';
const forkSource = source => new URL(source, forkcast).href;

function ForkItems({items}) {
  return items.map(({eip, links, label}) => <div className="fork-target" key={eip ?? links[0][0]}>
    {eip && <a href={`${forkcast}eips/${eip}/`}>EIP-{eip}</a>}
    <div>
      {label && <div>{label}</div>}
      {links && <span>{links.map(([path, text]) => <a key={path} href={path.startsWith('https://') ? path : `#/${path}`}>{text}</a>)}</span>}
    </div>
  </div>);
}

function Timeline() {
  return <section className="timeline" aria-label="Mainnet forks in sequence">
    <ol>{roadmap.forks.map(({name, source, target, targetSource, landed, items}) =>
      <li key={name} className={landed ? 'landed' : ''}>
        <h3><a href={forkSource(source)}>{name}</a>{' '}
          <small className="fork-date">
            ({landed ? 'live' : 'target'}: {targetSource ? <a href={forkSource(targetSource)}>{target}</a> : target})
          </small>
        </h3>
        <ForkItems items={items}/>
      </li>)}</ol>
  </section>;
}

export function Directory() {
  return <div className="wrap directory">
    <header><h1>Verified <em>Ethereum</em></h1>
      <p>Tracking testing, auditing, and formal verification of Ethereum protocols and their implementations.</p></header>
    <Timeline/>
    <section className="overview">
      <div className="overview-heading">
        <h2>Components</h2>
        <div className="key">{Object.entries(levels).map(([level, text]) =>
          <span key={level} data-level={level}>{text}</span>)}</div>
      </div>
      <Links section="Components" overview/>
    </section>
    <section><h2>Artifacts</h2><Links section="Artifacts"/></section>
  </div>;
}

export function ContractEvidence({id}) {
  const {name, status, milestone, milestoneSource, entries} = contracts[id];
  return <article className="wrap contract-evidence">
    <header className="document">
      <p className="eyebrow">{status}</p>
      <h1>{name}</h1>
      <p className="lede">{milestone} <a href={milestoneSource}>Source</a></p>
    </header>
    <dl>{entries.map(({label, text, link, extra}) => <div key={label}>
      <dt>{label}</dt>
      <dd>{text}{link && <div className="pins">
        <a href={link[1]}>{link[0]}</a>{extra && <a href={extra[1]}>{extra[0]}</a>}
      </div>}</dd>
    </div>)}</dl>
  </article>;
}

function Assurance({scheme, role}) {
  const {audit, auditUrl, tests, fuzz, fuzzLabel} = assurance[`${scheme}/${role}`];
  const spec = gen.specs[scheme];
  const pin = gen.release.specs.find(s => s.repo === spec.repo);
  const contract = role === 'contract';
  return <>
    <div className="assurance">
      <span>Audit status: {auditUrl ? <a href={auditUrl}>{audit || 'Unconfirmed (draft plan)'}</a> : audit || 'Unconfirmed'}</span>
      <span>Test coverage: {tests ? <a href={tests}>{tests.includes('/actions/') ? 'CI run' : 'Test suite'}</a> : 'No report'}</span>
      <span>Fuzzing: {fuzz ? <a href={fuzz}>{fuzzLabel || 'CI run'}</a> : 'No report'}</span>
    </div>
    {role !== 'protocol' && pin && pin.commit !== spec.commit &&
      <p className="proof-scope">
        {contract ? 'The proof covers an earlier contract, not the current verifier bytecode.' :
          <>The release evidence uses {names[scheme]} <Revision pin={pin}/>.</>}
        {' '}It does not establish conformance to the <a href={`#/${scheme}/protocol`}>canonical specification</a> <Revision pin={spec}/>.
      </p>}
  </>;
}

export function DocumentHeader({scheme, role, tab, parts, page}) {
  const spec = gen.specs[scheme], protocol = role === 'protocol', vm = scheme === 'vm';
  const suffix = role === 'verifier' && !vm && parts.length ? '/' + parts.join('/') : '';
  return <header className="wrap document">
    {site.drafts.includes(`${scheme}/${role}`) && <p className="draft">Draft</p>}
    <h1>{names[scheme]} <em>{labels[role]}</em></h1>
    <div className="pins">
      {protocol ? <>
        <a href={`${GH}${spec.repo}/blob/${spec.commit}/${vm ? 'doc/leanvm/main.tex' : 'formal/README.md'}`}>{vm ? 'Literate specification' : 'Scheme guide'}</a>
        <a href={`${GH}${spec.repo}/blob/${spec.commit}/${vm ? 'formal/Spec/LeanVm.lean' : spec.sections[0].formal}`}>Formal specification</a>
        <Revision pin={spec}/>
      </> : role === 'contract' ? <Revision pin={page.statements[0]}/> :
        <span>Latest release: <a href={`${GH}${LEANVM}/releases/tag/${gen.latest}`}>leanVM {gen.latest}</a>
          {gen.latest !== gen.release.tag && <> · Evidence: <a href={`${GH}${LEANVM}/releases/tag/${gen.release.tag}`}>{gen.release.tag}</a></>}
        </span>}
    </div>
    <Assurance scheme={scheme} role={role}/>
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
  return <section className="wrap spec">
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
    <span role="tooltip" id={id} hidden={hidden}>{children} Select a result to see the evidence.</span>
  </th>;
}

function Status({value, href}) {
  return <td><a href={href} className="result" data-value={value}>{value}</a></td>;
}

export function OrbitElfChecks({selected}) {
  return <article className="wrap client">
    <header className="document">
      <h1>Orbit devnet-1 linked-code checks</h1>
      <div className="pins">
        <a href={orbitElf.network}>Devnet inventory</a>
        <span>Linux x86-64 · published container images</span>
      </div>
    </header>
    <p>The checkers read the final ELF files with the caller check enabled. This tests whether the
      proved code survived linking. It does not show which code a running client calls.</p>
    <table className="integration orbit-elf">
      <thead><tr><th scope="col">Client</th><th scope="col">Result</th><th scope="col">Evidence</th></tr></thead>
      <tbody>{Object.entries(orbitElf.clients).map(([id, check]) =>
        <tr key={id}>
          <th scope="row"><a href={`#/artifacts/${id}`}>{gen.clients[id].name}</a></th>
          <td>{check.result}</td>
          <td>{check.finding}
            <details open={id === selected || undefined}>
              <summary>Artifact and checker</summary>
              <dl>
                <dt>Image manifest</dt><dd><code>{check.image}</code></dd>
                <dt>ELF path</dt><dd><code>{check.path}</code></dd>
                <dt>ELF SHA-256</dt><dd><code>{check.sha256}</code></dd>
                <dt>Checker</dt><dd><a href={orbitElf.checkers[check.checker]}>{check.checker}</a>{' '}
                  · {check.wrappers}</dd>
                {check.diagnostic && <><dt>Checker diagnostic</dt><dd><code>{check.diagnostic}</code></dd></>}
                <dt>Source</dt><dd><a href={check.source}>Client source</a></dd>
              </dl>
            </details>
          </td>
        </tr>)}</tbody>
    </table>
  </article>;
}

export function Product({id}) {
  const client = gen.clients[id];
  const selected = client ? client.snapshots.find(s => s.kind === 'Release') : gen.libraries[id];
  const {name, repo} = client || selected;
  return <article className="wrap client">
    <header className="document">
      <h1>{name}</h1>
      <div className="pins">
        <a href={`${GH}${repo}`}>GitHub · {repo}</a>
        <span>Current release: <a href={selected.url}>{selected.label}</a></span>
        <Revision pin={{repo, commit: selected.commit}}/>
      </div>
    </header>
    {Object.hasOwn(orbitElf.clients, id) && <p><a href={`${orbitElfRoute}/${id}`}>Orbit devnet-1 linked-code check</a></p>}
    {!client ? <p>{selected.description}</p> : <table className="integration">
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
          </th>
          <Status value={row.integrated} href={row.source}/>
          <Status value={row.verified} href={row.check}/>
        </tr>;
      })}</tbody>
    </table>}
  </article>;
}

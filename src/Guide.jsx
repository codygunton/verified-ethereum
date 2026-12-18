import {GH, LEANVM, gen, rel, ver, source} from './lib.js';

export const names = {sphincs: 'leanSPHINCS', xmss: 'leanXMSS', vm: 'leanVM'};
const labels = {protocol: 'Protocol', prover: 'Prover', verifier: 'Verifier', contract: 'Smart contract', guest: 'Guest program'};
const {consumer, dependency, artifact, stages, refs, jobs} = gen.production;

function Revision({pin}) {
  return <a href={`${GH}${pin.repo}/commit/${pin.commit}`}><code>{pin.commit.slice(0, 8)}</code></a>;
}

export function Update() {
  return <footer className="footer"><div className="wrap">
    <a href="#/">PQAI Ethereum / Index</a>
    <a href={`${import.meta.env.BASE_URL}last-update.txt`}>Last update {gen.update.date} · {gen.update.commit.slice(0, 8)} · View diff ↗</a>
  </div></footer>;
}

export function Directory() {
  return <div className="wrap directory">
    <header><h1>Formal Verification of <em>PQAI Ethereum</em></h1>
      <p>Selected specifications, proofs and the software they cover.</p></header>
    <section><h2>Protocols</h2>
      {Object.entries(names).map(([key, name]) => <div className="index-row" key={key}>
        <h3>{name}</h3>
        {['protocol', 'prover', 'verifier', key === 'vm' ? 'guest' : 'contract'].map(role =>
          <a key={role} href={`#/${key}/${role}`}>{labels[role]}</a>)}
        <Revision pin={gen.specs[key]}/>
      </div>)}
    </section>
    <section><h2>Production artifacts</h2>
      <div className="index-row product"><h3>Execution</h3><a href="#/production">{consumer.name}</a>
        <a href={dependency.url}>{dependency.package} {dependency.version}</a><span className="tag">Prototype</span><Revision pin={consumer}/></div>
      {['Consensus', 'Networking'].map(name => <div key={name} className="index-row product"><h3>{name}</h3><p>No artifact selected</p></div>)}
    </section>
  </div>;
}

export function DocumentHeader({scheme, role, tab, parts, page}) {
  const spec = gen.specs[scheme], protocol = role === 'protocol', vm = scheme === 'vm';
  const pin = protocol ? spec : role === 'contract' ? page.statements[0] : {repo: LEANVM, commit: rel.commit};
  const description = page?.description || (vm ? ver.stub.text : 'Select a package and platform to see which verifier runs and what the proof covers.');
  const suffix = role === 'verifier' && !vm && parts.length ? '/' + parts.join('/') : '';
  return <header className="wrap document">
    <p className="eyebrow"><a href="#/">Protocols</a> / <a href={`#/${scheme}/protocol`}>{names[scheme]}</a></p>
    <h1>{names[scheme]} <em>{labels[role].toLowerCase()}</em></h1>
    {!protocol && <p className="lede">{description}</p>}
    <div className="pins">
      {protocol ? <><a href={`${GH}${spec.repo}/blob/${spec.commit}/${vm ? 'doc/leanvm/main.tex' : 'formal/README.md'}`}>{vm ? 'Literate specification' : 'Scheme guide'} ↗</a>
        <a href={`${GH}${spec.repo}/blob/${spec.commit}/${vm ? 'formal/Spec/LeanVm.lean' : spec.sections[0].formal}`}>Formal specification ↗</a></>
        : <a href={`${GH}${pin.repo}/tree/${pin.commit}`}>{pin.repo === LEANVM ? rel.tag : pin.repo} ↗</a>}
      <Revision pin={pin}/>
      {role === 'prover' && !vm && <span>Scheme <Revision pin={spec}/></span>}
      {role === 'verifier' && vm && <a href={`${GH}${LEANVM}/commit/${ver.stub.head}`}>Proposal #{ver.stub.pr} ↗</a>}
    </div>
    <nav className="tabs" aria-label="Views">{[protocol ? 'spec' : 'trust', 'theorems'].map(id =>
      <a key={id} aria-current={tab === id ? 'page' : undefined} href={`#/${scheme}/${role}/${id}${suffix}`}>
        {id === 'spec' ? 'Spec viewer' : id === 'trust' ? 'Trust' : protocol ? 'Theorem viewer' : 'Theorems'}
      </a>)}</nav>
  </header>;
}

export function SpecViewer({scheme, selected, Listing}) {
  const spec = gen.specs[scheme], {sections} = spec;
  const current = sections.find(s => s.decl === selected) || sections[0];
  const lean = gen.statements[source(spec, {...spec, path: current.formal, decl: current.decl}, {}).key];
  return <section className="wrap spec">
    <nav aria-label="Specification correspondences">{sections.map((s, i) => <a key={s.decl} aria-current={current === s ? 'page' : undefined}
      href={`#/${scheme}/protocol/spec/${s.decl}`}><span className="num">0{i+1}</span> {s.title}</a>)}</nav>
    <div className="pair">
      <article><p className="eyebrow">{scheme === 'vm' ? 'Literate specification' : 'Reading guide'}</p>
        <h2>{current.title}</h2><p>{current.summary}</p>
        {scheme === 'vm' && !/[\\$]/.test(current.lines[0]) && <blockquote>{current.lines[0]}</blockquote>}
        <p className="sources"><a href={current.url}>{current.path} : {current.start} ↗</a></p>
        <details><summary>{scheme === 'vm' ? 'Original TeX' : 'Reference signer in Python'}</summary><Listing g={current}/></details>
      </article>
      <article><p className="eyebrow">Formal specification / Lean</p>
        <h3><a href={lean.url}><code>{current.decl}</code> ↗</a></h3><Listing g={lean}/>
      </article>
    </div>
  </section>;
}

export function Product() {
  const rows = [stages[0], {stage:'call', evidence:consumer.what}, {stage:'artifact', evidence:artifact.note}, ...stages.slice(1)];
  return <div className="wrap">
    <header className="document"><p className="eyebrow">Production artifacts / Execution / Prototype</p>
      <h1>{consumer.name} <em>leanSPHINCS</em></h1>
      <p className="lede">The precompile calls leanVM’s signature verifier. This integration predates {rel.tag}. Its proof coverage does not carry over.</p>
      <div className="pins"><a href={consumer.pr}>{consumer.name} ↗</a><Revision pin={consumer}/>
        <a href={dependency.url}>{dependency.package} {dependency.version} ↗</a><Revision pin={{...dependency, repo: LEANVM}}/></div>
    </header>
    {rows.map(({stage, evidence}) => <section className="evidence" key={stage}>
      <h3>{{manifest:'Package pin', call:'Client call', artifact:'Linux binary', tested:'Test evidence', distributed:'Distribution'}[stage]}</h3>
      <div><p>{evidence}</p>
        {stage === 'artifact' && <p><code>{artifact.path}</code><br/>SHA-256 <code>{artifact.sha256}</code></p>}
        {stage === 'manifest' && <p>SHA-256 <code>{dependency.nupkgSha256}</code></p>}
        {stage === 'distributed' && <a href={`${GH}${consumer.repo}/releases/tag/2.3.0`}>Nethermind 2.3.0 ↗</a>}
        <p className="sources">{[...refs,...jobs].filter(r => r.stage === stage).map(r => <a key={r.url} href={r.url}>{r.name || r.path.split('/').pop()} ↗</a>)}</p>
      </div></section>)}
  </div>;
}

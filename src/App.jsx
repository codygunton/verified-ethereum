import {useEffect, useState, Fragment} from "react";
import {ContractEvidence, Directory, DocumentHeader, GlobalNav, OrbitElfChecks, Product, SpecViewer, Update, contracts, names} from "./Guide.jsx";
import {
  site, sig, ver, gen, LEANVM, GH, NOTE_KINDS, fill, matches, viewOf, cellRoute, sameCell, varsOf,
  pkgLabel, platLabel, cellName, source, scopeText, firstCell,
} from "./lib.js";

const PIPELINE = `${import.meta.env.BASE_URL}pipeline.html`;
const CODE = /_|::|\/|\w\.\w|^-|^check-/;

function useHash() {
  const [hash, setHash] = useState(location.hash);
  useEffect(() => {
    const on = () => setHash(location.hash);
    addEventListener("hashchange", on);
    return () => removeEventListener("hashchange", on);
  }, []);
  return hash;
}


function A({href, children, className}) {
  const ext = /^https?:/.test(href);
  return <a href={href} className={className} {...(ext ? {target: "_blank", rel: "noopener"} : {})}>{children}</a>;
}

// Code-like tokens (paths, identifiers, flags) render as code; hyphenated words stay prose.
function Prose({text}) {
  return String(text).split(" ").map((tok, i) => {
    let [, pre, rest, post] = tok.match(/^(\(?)(.*?)([.,):;]*)$/s);
    while (post.startsWith(")") && rest.split("(").length > rest.split(")").length) {
      rest += ")";
      post = post.slice(1);
    }
    const sp = i ? " " : "";
    return rest && CODE.test(rest)
      ? <Fragment key={i}>{sp}{pre}<code>{rest}</code>{post}</Fragment>
      : <Fragment key={i}>{sp}{tok}</Fragment>;
  });
}

function Ref({doc, r, vars}) {
  const s = source(doc, r, vars), g = gen.refs[s.key];
  const text = <code>{s.decl || s.path}</code>;
  return g ? <A href={g.url}>{text}</A> : text;
}

function Sources({doc, refs, vars}) {
  if (!refs?.length) return null;
  return <p className="sources">{refs.map((r, i) => <Fragment key={i}>{i ? " " : ""}<Ref doc={doc} r={r} vars={vars}/></Fragment>)}</p>;
}

const Chip = ({status, children}) => <span className={`chip c-${status}`}>{children ?? status}</span>;

function Pipeline({scheme, role, view}) {
  const params = new URLSearchParams({scheme, role});
  if (view) {
    params.set("package", view.package);
    params.set("platform", view.platform);
  }
  const url = scheme === "sphincs" && role === "verifier" ? PIPELINE : `${PIPELINE}?${params}`;
  return <div className="wrap frame">
    <iframe src={url} title={`${names[scheme]} ${role} pipeline`}/>
  </div>;
}

// ---------------------------------------------------------------- statements

function Listing({g}) {
  let comment = false;
  return (
    <pre className="code">{g.lines.map((text, i) => {
      const muted = comment || /^\s*(\/-|--)/.test(text);
      if (text.trimStart().startsWith("/-")) comment = true;
      if (text.includes("-/")) comment = false;
      return <span key={i} className="line"><span className="ln">{g.start + i}</span><span className={muted ? "cm" : ""}>{text}</span></span>;
    })}</pre>
  );
}

function Statement({doc, s, vars}) {
  const src = source(doc, s, vars);
  const where = `${src.repo}@${src.commit.slice(0, 8)}: ${src.path}`;
  const g = gen.statements[src.key], r = gen.refs[src.key];
  const provedBy = s.provedBy && <> Proved by <Ref doc={doc} r={s.provedBy} vars={vars}/>.</>;
  return (
    <div className="stmt">
      {s.status === "pending" && <p><Chip status="pending">Not in this release</Chip> <A href={`${GH}${LEANVM}/pull/${s.pr}`}>Proposal #{s.pr}</A></p>}
      {g && <p className="eyebrow">Lean / {g.kind === "def" ? "Definition" : g.kind}</p>}
      <h4><code>{src.decl}</code></h4>
      <p><Prose text={fill(s.gloss, vars)}/></p>
      {s.text !== false && g ? (
        <>
          <Listing g={g}/>
          <p className="sources">{g.lines.at(-1).trimEnd().endsWith(":= by") && "Proof omitted. "}
            <A href={g.url}><code>{where}</code></A>, lines {g.start} to {g.start + g.lines.length - 1}.{provedBy}</p>
        </>
      ) : r && <p className="sources"><A href={r.url}><code>{where}</code></A>.{provedBy}</p>}
    </div>
  );
}

function Theorems({doc, view = {}, vars = {}, entries = doc.statements}) {
  const list = entries.filter(s => matches(s.scope, view));
  const [selected, select] = useState(0);
  return <div className="reader wrap">
    <nav aria-label="Theorems">
      {list.map((s, i) => <button key={i} aria-pressed={selected === i} onClick={() => select(i)}>
        <span className="num">{String(i + 1).padStart(2, "0")}</span>
        {s.status === "pending" ? `${s.decl.replace(/^.*Statement\./, "")} (proposal)` : fill(s.decl, vars).split(".").pop()}
      </button>)}
    </nav>
    <Statement doc={doc} s={list[selected]} vars={vars}/>
  </div>;
}

// ---------------------------------------------------------------- signatures

function NoteLinks({n}) {
  const out = [];
  if (n.issue) out.push(<A key="i" href={`${GH}${LEANVM}/issues/${n.issue}`}>Issue #{n.issue}</A>);
  if (n.url) out.push(<A key="u" href={n.url}>{n.url.replace(GH, "")}</A>);
  return out.length ? <p className="sources">{out}</p> : null;
}

function Options({label, options}) {
  return (
    <div className="options">
      <p className="opt-label">{label}</p>
      <div className="opt-grid">{options.map(o => (
        <a key={o.text} href={o.href} aria-current={o.on ? "true" : undefined} className={`opt${o.on ? " on" : ""}`}>
          <span className="opt-text">{o.text}</span>
          {o.status && <span className={`opt-status c-${o.status.cell}`}><span className="dot"/>{o.status.label}</span>}
        </a>
      ))}</div>
    </div>
  );
}

function Signatures({scheme, parts, tab}) {
  const b = sig.baseline;
  const [pkgId = b.package, platId = b.platform] = parts;
  if (!site.packages.some(p => p.id === pkgId) || !site.platforms.some(p => p.id === platId))
    return <p className="wrap section">Unknown package or platform. <a href={`#/${scheme}/verifier`}>Reset selection</a></p>;
  const view = viewOf(pkgId, platId, scheme), base = viewOf(b.package, b.platform, b.scheme);
  const isBase = sameCell(view, base);
  const vars = varsOf(sig, view), baseVars = varsOf(sig, base);
  const cell = site.deliveries[view.delivery];
  const notes = sig.notes.filter(n => matches(n.scope, view));
  const noProof = sig.notes.find(n => n.id === "no-proof");
  const delivery = v => site.deliveries[v.delivery];
  return <>
      <div className="wrap signature">
        <p className="status-line"><Chip status={cell.cell}>{cell.label}</Chip> {site.cellLegend[cell.cell]}</p>
        <details className="picker">
          <summary>{platLabel(platId)} · {pkgLabel(pkgId)} <span>Change</span></summary>
          <Options label="Platform" options={site.platforms.map(p => {
            const v = viewOf(pkgId, p.id, scheme);
            return {text: p.label, href: cellRoute(v, tab), on: p.id === platId, status: delivery(v)};
          })}/>
          <Options label="Package" options={site.packages.map(p => {
            const v = viewOf(p.id, platId, scheme);
            return {text: p.label, href: cellRoute(v, tab), on: p.id === pkgId, status: delivery(v)};
          })}/>
        </details>
      </div>
      {tab === "theorems" ? <Theorems doc={sig} view={view} vars={vars} entries={sig.statements.filter(s => !s.repo)}/> : <>
      {view.delivery === "none" ? <p className="wrap notice"><Prose text={fill(noProof.text, vars)}/></p>
        : <Pipeline scheme={scheme} role="verifier" view={view}/>}
      <section className="section alt" id="assumptions">
        <div className="wrap">
          <h2>Assumptions and gaps</h2>
          {NOTE_KINDS.map(([kind, title]) => {
            const list = notes.filter(n => n.kind === kind);
            return list.length ? (
              <Fragment key={kind}>
                <h3 className="sub">{title}</h3>
                <div className="tiles two">{list.map(n => (
                  <div className="tile note" key={n.id} id={`note-${n.id}`}>
                    <h4>{fill(n.title, vars)}{!isBase && !matches(n.scope, base) && <span className="tag">Not in the baseline</span>}</h4>
                    <p><Prose text={fill(n.text, vars)}/></p>
                    <NoteLinks n={n}/>
                    <Sources doc={sig} refs={n.refs} vars={vars}/>
                  </div>
                ))}</div>
              </Fragment>
            ) : null;
          })}
        </div>
      </section>

      <section className="section" id="baseline">
        <div className="wrap">{isBase ? <Digressions base={base}/> : <Compare view={view} base={base} notes={notes} vars={vars} baseVars={baseVars}/>}</div>
      </section>
      </>}
    </>;
}

function Digressions({base}) {
  return (
    <>
      <h2>Digressions from the baseline</h2>
      <p className="lede">Each item holds only where its scope says. Every other combination is this page plus the items that match it.</p>
      <div className="table-card"><table className="data">
        <thead><tr><th>Item</th><th>Kind</th><th>Applies to</th><th>Example</th></tr></thead>
        <tbody>{sig.notes.filter(n => !matches(n.scope, base)).map(n => {
          const t = firstCell(n.scope);
          return (
            <tr key={n.id}><td>{fill(n.title, varsOf(sig, t))}</td><td><Chip status={n.kind === "gap" ? "gap" : "neutral"}>{n.kind}</Chip></td>
              <td>{scopeText(n.scope)}</td><td><a href={cellRoute(t)}>{cellName(t)}</a></td></tr>
          );
        })}</tbody>
      </table></div>
    </>
  );
}

function Compare({view, base, notes, vars, baseVars}) {
  const added = notes.filter(n => !matches(n.scope, base));
  const dropped = sig.notes.filter(n => matches(n.scope, base) && !matches(n.scope, view));
  const Line = ({n, v}) => <li><b>{fill(n.title, v)}</b> <span className="soft">{n.kind}, {scopeText(n.scope)}</span></li>;
  return (
    <>
      <h2>Compared with the baseline</h2>
      <p className="lede">The <a href={cellRoute(base)}>baseline</a> is {cellName(base)}.</p>
      <div className="tiles two">
        <div className="tile"><h3>Added here</h3>
          {added.length ? <ul className="plain">{added.map(n => <Line key={n.id} n={n} v={vars}/>)}</ul> : <p className="soft">None.</p>}</div>
        <div className="tile"><h3>Baseline items that do not apply here</h3>
          {dropped.length ? <ul className="plain">{dropped.map(n => <Line key={n.id} n={n} v={baseVars}/>)}</ul> : <p className="soft">None.</p>}</div>
      </div>
    </>
  );
}

// ---------------------------------------------------------------- verifier, release

function Endpoint({scheme, role, mode, parts}) {
  const protocol = role === "protocol";
  const tab = mode === "theorems" ? mode : protocol ? "spec" : "trust";
  const page = gen.pages[scheme][role];
  const native = role === "verifier" && scheme !== "vm";
  let content;
  if (native) content = <Signatures scheme={scheme} parts={parts} tab={tab}/>;
  else if (tab === "spec") content = <SpecViewer scheme={scheme} selected={parts[0]} Listing={Listing}/>;
  else if (tab === "theorems") {
    const doc = scheme === "vm" ? ver : sig;
    const entries = [...(page?.statements || [])];
    if (scheme === "vm") {
      for (const s of ver.statements) {
        if (role !== "verifier" && s.decl !== "Security.Theorems") continue;
        if (!entries.some(e => e.decl === s.decl)) entries.push(s);
      }
    }
    content = <Theorems doc={doc} view={{scheme}} entries={entries} vars={sig.vars[scheme] || {}}/>;
  } else content = <Pipeline scheme={scheme} role={role}/>;
  return <>
    <DocumentHeader scheme={scheme} role={role} tab={tab} parts={parts} page={page}/>
    {content}
  </>;
}

// ---------------------------------------------------------------- shell

export default function App() {
  const hash = useHash();
  const parts = hash.slice(1).split("/");
  if (parts[0] === "") parts.shift();
  if (parts[0] === "signatures") parts.splice(0, 4, parts[3] || sig.baseline.scheme, "verifier", "trust", ...parts.slice(1, 3));
  if (parts[0] === "pipeline") parts.splice(0, 1, "sphincs", "verifier");
  if (parts[0] === "verifier") parts.unshift("vm");
  const [page = "", ...rest] = parts;
  useEffect(() => { scrollTo(0, 0); }, [hash]);

  const [role, mode, ...selection] = rest;
  const valid = Object.hasOwn(names, page) && (role === "verifier" || Object.hasOwn(gen.pages[page], role));
  let body;
  if (valid) body = <Endpoint key={hash} scheme={page} role={role} mode={mode} parts={selection}/>;
  else if (page === "contracts" && Object.hasOwn(contracts, role)) body = <ContractEvidence id={role}/>;
  else if (page === "artifacts" && role === "orbit-devnet-1") body = <OrbitElfChecks key={hash} selected={mode}/>;
  else if (page === "artifacts" && (Object.hasOwn(gen.clients, role) || Object.hasOwn(gen.libraries, role)))
    body = <Product id={role}/>;
  else body = <Directory/>;

  return <>
    <GlobalNav/>
    <main>{body}</main>
    <Update/>
  </>;
}

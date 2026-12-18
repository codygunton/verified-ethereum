import {useEffect, useRef, useState, Fragment} from "react";
import Silicon from "./Silicon.jsx";
import {
  site, sig, ver, rel, gen, LEANVM, GH, LINE, NOTE_KINDS, fill, matches, viewOf, cellRoute, sameCell, varsOf,
  pkgLabel, platLabel, cellName, source, effectiveEdges, mermaidText, scopeText, firstCell,
} from "./lib.js";

const PIPELINE = `${import.meta.env.BASE_URL}pipeline.html`;
const CODE = /_|::|\/|\w\.\w|^-|^check-/;

async function renderMap(text) {
  const {default: mermaid} = await import("mermaid");
  mermaid.initialize({
    startOnLoad: false, theme: "base",
    flowchart: {htmlLabels: true, curve: "basis", nodeSpacing: 36, rankSpacing: 54, padding: 14},
    themeVariables: {
      fontFamily: "Inter Variable, sans-serif", fontSize: "15px", primaryColor: "#ffffff",
      primaryBorderColor: "#9bb3a9", primaryTextColor: "#1e332f", lineColor: "#52625d",
      clusterBkg: "#e8ede3", clusterBorder: "#c3c9bd", edgeLabelBackground: "#f5f4ed",
    },
  });
  return mermaid.render(`tm${Math.random().toString(36).slice(2)}`, text);
}

function useHash() {
  const [hash, setHash] = useState(location.hash);
  useEffect(() => {
    const on = () => setHash(location.hash);
    addEventListener("hashchange", on);
    return () => removeEventListener("hashchange", on);
  }, []);
  return hash;
}

const scrollToId = id => document.getElementById(id)?.scrollIntoView({behavior: "smooth", block: "start"});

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

const Job = ({name}) => gen.jobs[name] ? <A href={gen.jobs[name]}>{name}</A> : name;

function GlobalNav({page}) {
  const items = [["", "Overview"], ["pipeline", "Pipeline"], ["signatures", "Signatures"], ["verifier", "leanVM verifier"],
    ["release", `Release ${rel.tag.replace("bindings-", "")}`]];
  return (
    <nav className="gnav"><div className="gnav-inner">
      <a className="brand" href="#/">
        <svg width="28" height="30" viewBox="0 0 28 30" fill="currentColor" aria-hidden="true">
          <path d="M1 8 14 1l13 7v5L14 6 1 13zm0 8 13-7 13 7v5l-13-7-13 7zm3 7 10-6 10 6-10 6z"/>
        </svg>leanVM
      </a>
      <div className="gnav-links">{items.map(([id, label]) =>
        <a key={id} href={id === "release" ? `#/release/${rel.tag}` : `#/${id}`} aria-current={page === id ? "page" : undefined}>{label}</a>)}
      </div>
    </div></nav>
  );
}

function LocalNav({title, sections, cta}) {
  return (
    <div className="lnav"><div className="lnav-inner">
      <span className="lnav-title">{title}</span>
      <div className="lnav-links">
        {sections.map(([id, label]) => <button key={id} onClick={() => scrollToId(id)}>{label}</button>)}
        {cta}
      </div>
    </div></div>
  );
}

// ---------------------------------------------------------------- overview

function Matrix() {
  const [scheme, select] = useState(sig.baseline.scheme);
  const names = {proved: "Proved", conditional: "Conditional", gap: "Link gap", outside: "Tested", pending: "In review"};
  function entry(platform, status, href, label) {
    return <a key={platform.id} className={`mcell c-${status}`} href={href} title={label}>
      <span className="platform">{platform.label}</span><span className="dot"/>{names[status]}
    </a>;
  }
  return <section className="section wrap" id="coverage">
    <div className="toolbar">
      <h2>Proof coverage</h2>
      <div className="segmented" role="group" aria-label="Signature scheme">
        {Object.entries(sig.vars).map(([id, s]) =>
          <button key={id} aria-pressed={scheme === id} onClick={() => select(id)}>{s.name}</button>)}
      </div>
    </div>
    <div className="matrix">
      <div className="mrow mhead"><div>Package</div>{site.platforms.map(p => <div key={p.id}>{p.label}</div>)}</div>
      {site.packages.map(pkg => <div className="mrow" key={pkg.id}>
        <div className="mpkg">{pkg.label}</div>
        {site.platforms.map(p => {
          const v = viewOf(pkg.id, p.id, scheme), d = site.deliveries[v.delivery];
          return entry(p, d.cell, cellRoute(v), d.label);
        })}
      </div>)}
      <div className="mrow">
        <div className="mpkg">{ver.title} <span className="soft">· All packages</span></div>
        {site.platforms.map(p => {
          const c = ver.matrix.cells[p.id];
          return entry(p, c.status, "#/verifier", c.text);
        })}
      </div>
    </div>
    <p className="caption">Conditional proofs require your linker to preserve the instructions. The AArch64 linker for Java and .NET can change them. On macOS and Windows, tests cover the Rust verifier.</p>
    <a className="more" href={`#/release/${rel.tag}`}>Browse release artifacts</a>
  </section>;
}

function Overview() {
  return <>
    <section className="intro">
      <div className="wrap">
        <div className="copy">
          <h1>Formal<br/><em>verification</em></h1>
          <p>{site.lead}</p>
          <div className="ctas">
            <a className="btn" href="#/signatures">Explore proofs</a>
            <a className="more" href="#/pipeline">View pipeline</a>
          </div>
        </div>
        <Silicon/>
      </div>
    </section>
    <Matrix/>
    <section className="section alt">
      <div className="wrap claims">
        <h2>What the proofs cover</h2>
        <div>{site.claims.map(c => <article key={c.n} className="claim">
          <span className="num">0{c.n}</span>
          <div><h3>{c.title}</h3><p><Prose text={c.text}/></p></div>
        </article>)}</div>
      </div>
    </section>
    <section className="section viewer" id="pipeline">
      <div className="wrap wide">
        <div className="toolbar"><h2>leanSPHINCS pipeline</h2>
          <a className="more" href="#/pipeline">Expand pipeline</a></div>
        <div className="frame"><iframe src={PIPELINE} title="leanSPHINCS verification pipeline" loading="lazy"/></div>
      </div>
    </section>
    <section className="section wrap">
      <h2>{ver.title}</h2>
      <p className="lede">{ver.stub.text}</p>
      <a className="more" href="#/verifier">See the proposed proof</a>
    </section>
  </>;
}

function PipelinePage() {
  return (
    <>
      <LocalNav title="Pipeline" sections={[]} cta={<a className="btn small" href={PIPELINE} target="_blank" rel="noopener">Open alone</a>}/>
      <div className="fullframe"><iframe src={PIPELINE} title="leanSPHINCS verification pipeline"/></div>
    </>
  );
}

// ---------------------------------------------------------------- trust map

function TrustMap({doc, edges, vars}) {
  const box = useRef(null);
  const [svg, setSvg] = useState(null);
  const [error, setError] = useState(null);
  const [active, setActive] = useState(null);
  const [full, setFull] = useState(false);
  const text = mermaidText(doc, edges, vars);

  useEffect(() => {
    let live = true;
    renderMap(text)
      .then(r => live && setSvg(r.svg), e => live && setError(e.message));
    return () => { live = false; };
  }, [text]);

  useEffect(() => {
    if (!svg) return;
    box.current.innerHTML = svg;
    for (const g of box.current.querySelectorAll("g.edgeLabel")) {
      const n = parseInt(g.textContent);
      if (Number.isNaN(n)) continue;
      g.dataset.edge = n;
      g.setAttribute("role", "button");
      g.setAttribute("tabindex", "0");
      g.onkeydown = ev => {
        if (ev.key === "Enter" || ev.key === " ") {
          ev.preventDefault();
          g.onclick();
        }
      };
      g.onclick = () => {
        setActive(String(n));
        document.getElementById(`edge-${n}`)?.scrollIntoView({behavior: "smooth", block: "center"});
      };
    }
  }, [svg]);

  useEffect(() => {
    if (!svg) return;
    for (const g of box.current.querySelectorAll("g.edgeLabel")) g.classList.toggle("on", g.dataset.edge === active);
  }, [svg, active]);

  useEffect(() => {
    if (!svg) return;
    const drawing = box.current.querySelector("svg");
    drawing.style.width = full ? `${drawing.viewBox.baseVal.width}px` : "100%";
  }, [svg, full]);

  return (
    <>
      <div className={`map-card${full ? " full" : ""}`}>
        <button className="map-toggle" onClick={() => setFull(!full)}>{full ? "Fit to width" : "Actual size"}</button>
        {error ? <p className="c-gap">The trust map did not render: {error}</p>
          : <div className="map" ref={box}/>}
      </div>
      <ul className="line-legend">{Object.entries(site.edgeLegend).map(([k, t]) => {
        const l = LINE[k];
        return (
          <li key={k}>
            <svg width="34" height="8" aria-hidden="true"><line x1="0" y1="4" x2="34" y2="4" stroke={l.c} strokeWidth={l.w} strokeDasharray={l.d || undefined}/></svg>
            <b style={{color: l.c}}>{k}</b> {t}
          </li>
        );
      })}</ul>
      <h3 className="sub">The arrows</h3>
      <p className="hint">Select a label on the map to jump to its arrow.</p>
      <div className="arrows">
        {edges.map(e => {
          const [, n, title] = fill(e.label, vars).match(/^(\d+)\.\s*(.*)$/);
          return (
            <details key={e.id} id={`edge-${e.id}`} className="arrow" open={active === e.id}>
              <summary onClick={ev => {
                ev.preventDefault();
                setActive(active === e.id ? null : e.id);
              }}><span className="n">{n}</span>{title}<Chip status={e.status}/></summary>
              {e.here.map((h, i) => <p key={i} className="here"><b>{fill(h.title, vars)}.</b> <Prose text={fill(h.text, vars)}/></p>)}
              <p>{e.here.length > 0 && <b>Baseline: </b>}<Prose text={fill(e.what, vars)}/></p>
              {e.evidence && <p><b>Evidence{e.here.length ? " for the baseline" : ""}.</b> <Prose text={fill(e.evidence, vars)}/></p>}
              {e.close && <p><b>To close it.</b> <Prose text={fill(e.close, vars)}/></p>}
              <Sources doc={doc} refs={e.refs} vars={vars}/>
            </details>
          );
        })}
      </div>
    </>
  );
}

// ---------------------------------------------------------------- statements

function Listing({g}) {
  let comment = false;
  return (
    <pre className="code">{g.lines.map((text, i) => {
      const muted = comment || /^\s*(\/-|--)/.test(text);
      if (text.trimStart().startsWith("/-")) comment = true;
      if (text.includes("-/")) comment = false;
      return <span key={i} className="line"><span className="ln">{g.start + i}</span><span className={muted ? "cm" : ""}>{text}</span>{"\n"}</span>;
    })}</pre>
  );
}

function Statement({doc, s, vars}) {
  const src = source(doc, s, vars);
  const where = src.repo === LEANVM ? src.path : `${src.repo}: ${src.path}`;
  const g = gen.statements[src.key], r = gen.refs[src.key];
  const provedBy = s.provedBy && <> Proved by <Ref doc={doc} r={s.provedBy} vars={vars}/>.</>;
  if (s.status === "pending") {
    return (
      <div className="stmt">
        <h4><code>{src.decl}</code> <Chip status="pending">in review</Chip></h4>
        <p><Prose text={fill(s.gloss, vars)}/></p>
        <p className="sources"><code>{where}</code> in <A href={`${GH}${LEANVM}/pull/${s.pr}/files`}>#{s.pr}</A></p>
      </div>
    );
  }
  return (
    <div className="stmt">
      <h4><code>{src.decl}</code></h4>
      <p><Prose text={fill(s.gloss, vars)}/></p>
      {s.text !== false && g ? (
        <>
          <Listing g={g}/>
          <p className="sources"><A href={g.url}><code>{where}</code></A>, lines {g.start} to {g.start + g.lines.length - 1}.{provedBy}</p>
        </>
      ) : r && <p className="sources"><A href={r.url}><code>{where}</code></A>.{provedBy}</p>}
    </div>
  );
}

function Statements({doc, view, vars}) {
  return [1, 2, 3].map(n => {
    const list = doc.statements.filter(s => s.claim === n && matches(s.scope, view));
    return list.length ? (
      <div className="claim-group" key={n}>
        <h3 className="sub"><span className="num small">{n}</span>{site.claimTitles[n].replace(/^Claim \d+: (.)/, (m, c) => c.toUpperCase())}.</h3>
        {list.map((s, i) => <Statement key={i} doc={doc} s={s} vars={vars}/>)}
      </div>
    ) : null;
  });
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

function Signatures({parts}) {
  const b = sig.baseline;
  let [pkgId = b.package, platId = b.platform, scheme = b.scheme] = parts;
  const known = site.packages.some(p => p.id === pkgId) && site.platforms.some(p => p.id === platId) && Object.hasOwn(sig.vars, scheme);
  if (!known) [pkgId, platId, scheme] = [b.package, b.platform, b.scheme];
  const view = viewOf(pkgId, platId, scheme), base = viewOf(b.package, b.platform, b.scheme);
  const isBase = sameCell(view, base);
  const vars = varsOf(sig, view), baseVars = varsOf(sig, base);
  const cell = site.deliveries[view.delivery];
  const edges = effectiveEdges(sig, view);
  const notes = sig.notes.filter(n => matches(n.scope, view));
  const noProof = sig.notes.find(n => n.id === "no-proof");
  const delivery = v => site.deliveries[v.delivery];

  return (
    <>
      <LocalNav title="Signature verification"
        sections={[["map", "Trust map"], ["statements", "Statements"], ["assumptions", "Assumptions"], ["baseline", "Baseline"]]}/>
      <section className="hero left">
        <div className="wrap">
          {known || <p className="c-gap">Unknown cell; this is the baseline.</p>}
          <p className="eyebrow">{pkgLabel(pkgId)}</p>
          <h1>{sig.vars[scheme].name} <em>on {platLabel(platId)}</em></h1>
          <p className="status-line"><Chip status={cell.cell}>{cell.label}</Chip> {site.cellLegend[cell.cell]}</p>
          {isBase && <p className="caption">This is the baseline. See how other packages and platforms differ in the comparison below.</p>}
          <Options label="Scheme" options={Object.entries(sig.vars).map(([s, sv]) =>
            ({text: sv.name, href: cellRoute(viewOf(pkgId, platId, s)), on: s === scheme}))}/>
          <Options label="Platform" options={site.platforms.map(p => {
            const v = viewOf(pkgId, p.id, scheme);
            return {text: p.label, href: cellRoute(v), on: p.id === platId, status: delivery(v)};
          })}/>
          <Options label="Package" options={site.packages.map(p => {
            const v = viewOf(p.id, platId, scheme);
            return {text: p.label, href: cellRoute(v), on: p.id === pkgId, status: delivery(v)};
          })}/>
        </div>
      </section>

      <section className="section alt" id="map">
        <div className="wrap wide">
          <h2>Trust map</h2>
          <p className="lede">Each arrow is one step from the specification to the verdict that your program receives.</p>
          {view.delivery !== "none" ? <TrustMap key={cellRoute(view)} doc={sig} edges={edges} vars={vars}/>
            : <div className="tile notice"><p><Prose text={fill(noProof.text, vars)}/></p></div>}
        </div>
      </section>

      <section className="section" id="statements">
        <div className="wrap">
          <h2>Statements</h2>
          <p className="lede">The theorems behind each claim, quoted from the pinned commits.</p>
          <Statements doc={sig} view={view} vars={vars}/>
        </div>
      </section>

      <section className="section alt" id="assumptions">
        <div className="wrap wide">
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
        <div className="wrap wide">{isBase ? <Digressions base={base}/> : <Compare view={view} base={base} notes={notes} vars={vars} baseVars={baseVars}/>}</div>
      </section>
    </>
  );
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
      <p className="lede">The <a href="#/signatures">baseline</a> is {cellName(base)}.</p>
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

function Verifier() {
  const edges = effectiveEdges(ver, {});
  return (
    <>
      <LocalNav title={ver.title} sections={[["map", "Trust map"], ["statements", "Statements"]]}
        cta={<A className="btn small" href={`${GH}${LEANVM}/pull/${ver.stub.pr}`}>#{ver.stub.pr}</A>}/>
      <section className="hero">
        <p className="eyebrow">In review</p>
        <h1>{ver.title}</h1>
        <p className="subhead"><Prose text={ver.stub.text}/></p>
        <p className="ctas"><A className="more" href={`${GH}${LEANVM}/pull/${ver.stub.pr}`}>Pull request #{ver.stub.pr}, head <code>{ver.stub.head.slice(0, 8)}</code></A></p>
      </section>
      <section className="section alt" id="map">
        <div className="wrap wide">
          <h2>Trust map</h2>
          <TrustMap doc={ver} edges={edges} vars={{}}/>
        </div>
      </section>
      <section className="section" id="statements">
        <div className="wrap"><h2>Statements</h2><Statements doc={ver} view={{}} vars={{}}/></div>
      </section>
    </>
  );
}

function Release() {
  const facts = [
    ["Tag", <A href={`${GH}${LEANVM}/releases/tag/${rel.tag}`}>{rel.tag}</A>],
    ["Commit", <A href={`${GH}${LEANVM}/commit/${rel.commit}`}><code>{rel.commit.slice(0, 12)}</code></A>],
    ["Date", rel.date],
    ["Workflow run", <A href={`${GH}${LEANVM}/actions/runs/${rel.run}`}>{rel.run}</A>],
    ["Specifications", rel.specs.map((s, i) => <div key={i}><A href={`${GH}${s.repo}/tree/${s.commit}`}>{s.name} <code>{s.commit.slice(0, 7)}</code></A></div>)],
    ["Proof jobs", rel.proofJobs.map(j => <div key={j}><Job name={j}/></div>)],
  ];
  return (
    <>
      <LocalNav title={`Release ${rel.tag}`} sections={[["channels", "Channels"], ["artifacts", "Artifacts"]]}
        cta={<A className="btn small" href={`${GH}${LEANVM}/releases/tag/${rel.tag}`}>GitHub</A>}/>
      <section className="hero">
        <p className="eyebrow">Release</p>
        <h1 className="headline">{rel.tag}</h1>
        <p className="subhead">{site.headline}</p>
      </section>
      <section className="section alt">
        <div className="wrap wide">
          <div className="tiles three">{facts.map(([k, v]) => <div className="tile fact" key={k}><p className="eyebrow">{k}</p><div>{v}</div></div>)}</div>
        </div>
      </section>
      <section className="section" id="channels">
        <div className="wrap wide">
          <h2>Channels</h2>
          <div className="tiles three">{rel.channels.map(c => (
            <div className="tile" key={c.name}><h3><A href={c.url}>{c.name}</A></h3>
              <p className="sources">{c.jobs.map(j => <span key={j}><Job name={j}/> </span>)}</p></div>
          ))}</div>
        </div>
      </section>
      <section className="section alt" id="artifacts">
        <div className="wrap xwide">
          <h2>Artifacts</h2>
          <p className="lede">Each coverage entry opens its page. "Checked in" lists the jobs that ran the Lean checker on the artifact.</p>
          <div className="table-card"><table className="data">
            <thead><tr><th>Artifact</th><th>Channel</th><th>Coverage</th><th>Built in</th><th>Checked in</th></tr></thead>
            <tbody>{rel.artifacts.map(a => (
              <tr key={a.name}>
                <td><b>{a.name}</b></td><td>{a.channel}</td>
                <td>{a.platforms.map(id => {
                  const v = viewOf(a.package, id, "sphincs"), d = site.deliveries[v.delivery];
                  return <a key={id} href={cellRoute(v)} className={`mcell inline c-${d.cell}`}><span className="dot"/>{platLabel(id)}: {d.label}</a>;
                })}</td>
                <td className="jobs">{a.jobs.map(j => <div key={j}><Job name={j}/></div>)}</td>
                <td className="jobs">{a.checkedIn.length ? a.checkedIn.map(j => <div key={j}><Job name={j}/></div>) : <span className="soft">none</span>}</td>
              </tr>
            ))}</tbody>
          </table></div>
        </div>
      </section>
    </>
  );
}

// ---------------------------------------------------------------- shell

export default function App() {
  const hash = useHash();
  const parts = hash.slice(1).split("/");
  if (parts[0] === "") parts.shift();
  const [page = "", ...rest] = parts;
  useEffect(() => { scrollTo(0, 0); }, [hash]);

  let body, nav = page;
  if (page === "signatures") body = <Signatures parts={rest}/>;
  else if (page === "verifier") body = <Verifier/>;
  else if (page === "pipeline") body = <PipelinePage/>;
  else if (page === "release" && rest[0] === rel.tag) body = <Release/>;
  else { body = <Overview/>; nav = ""; }

  return (
    <>
      <GlobalNav page={nav}/>
      <main>{body}</main>
      {page !== "pipeline" && (
        <footer className="footer"><div className="wrap wide">
          <a href={`#/release/${rel.tag}`}>{rel.tag}</a>
          <A href={`${GH}${LEANVM}/tree/${rel.commit}`}>Source at {rel.commit.slice(0, 8)} ↗</A>
        </div></footer>
      )}
    </>
  );
}

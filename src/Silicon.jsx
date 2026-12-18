const plane = 'matrix(.91 .43 -.91 .43 0 0)';
const labels = ['Specification', 'Machine code', 'Linked binary'];
const tracks = Array.from({length: 15}, (_, i) => {
  const x = (i - 7) * 10;
  const y = 81 + i % 3 * 9;
  return <g key={i} transform={`translate(${x} 0)`}>
    <path d={`M0 46V63l${x / 5} ${Math.abs(x / 5)}V${y}`} fill="none"/>
    <circle cx={x / 5} cy={y} r="2.2"/>
  </g>;
});

function Tree({x = 0, y = -76, depth = 0}) {
  const dx = 42 / 2 ** depth;
  return <g transform={`translate(${x} ${y})`}>
    {depth < 3 && <>
      <path d={`M0 0V24M${-dx} 52V24H${dx}V52`} fill="none" strokeWidth="2"/>
      <Tree x={-dx} y={52} depth={depth + 1}/><Tree x={dx} y={52} depth={depth + 1}/>
    </>}
    <circle r={depth === 3 ? 5 : 8} fill={depth ? '#ecede1' : '#c15730'} strokeWidth="2"/>
  </g>;
}

export default function Silicon() {
  return <svg className="silicon" viewBox="0 0 590 438" aria-hidden="true" stroke="#24524e" fill="#24524e">
    <defs>
      <pattern id="dots" width="14" height="14" patternUnits="userSpaceOnUse"><circle r=".95" cx="7" cy="7" stroke="none"/></pattern>
      <pattern id="hatch" width="4" height="4" patternUnits="userSpaceOnUse"><path d="M0 4 4 0" strokeWidth=".65"/></pattern>
      <rect id="sheet" x="-115" y="-115" width="230" height="230" rx="7" transform={plane}/>
      <g id="leads">{tracks}</g>
    </defs>
    <rect x="0" width="590" height="438" fill="url(#dots)" opacity=".24" stroke="none"/>
    <g transform="translate(225 116)">
      <path d="M-206 0V204M206 0V204M0 -98V302" strokeDasharray="3 5"/>
      <use href="#sheet" y="218" fill="url(#hatch)" opacity=".42"/>
      {[2,1,0].map(i => <g key={i} transform={`translate(0 ${i * 98})`}>
        <use href="#sheet" y="8" fill="#437670"/>
        <use href="#sheet" y="4" fill="#b7cbc0"/>
        <use href="#sheet" fill={['#e4ece0','#b6d5ca','#81b4a7'][i]} fillOpacity=".92" strokeWidth="1.7"/>
        <g transform={plane}>
          <rect x="-106" y="-106" width="212" height="212" fill="none" strokeWidth=".8"/>
          {i === 0 && <Tree/>}
          {i === 1 && <g fontSize="12" fontFamily="monospace" stroke="none">
            {['push rbp','mov rbp, rsp','push r15','push r14','push r13'].map((line,j) =>
              <text key={j} x={33 - j * 20} y={7 + j * 21}>{line}</text>)}
          </g>}
          {i === 2 && <>{[0,90,180,270].map(a => <use key={a} href="#leads" transform={`rotate(${a})`}/>)}
            <rect x="-54" y="-54" width="108" height="108" fill="#24524e"/>
            <rect x="-48" y="-48" width="96" height="96" fill="#a0c2b4"/>
            <rect x="-45" y="-45" width="90" height="90" fill="url(#hatch)"/>
          </>}
        </g>
        <path d="M150 -16H214l22 -22H349" fill="none"/>
        <circle cx="150" cy="-16" r="4.5" stroke="#f3f2e8" fill="#bc502b"/>
        <text x="239" y="-48" stroke="none" fontSize="15" fontWeight="550">{labels[i]}</text>
        <text x="239" y="-69" stroke="none" fill="#a04527" fontFamily="monospace" fontSize="12">0{i + 1}</text>
      </g>)}
    </g>
  </svg>;
}

import {useId} from "react"
// Un solo motivo en cada pantalla. El dibujo no representa ni procesa el secreto.
export function LockArt({ open = false }: { open?: boolean }) {
  const art = useId().replace(/[^a-z0-9-]/gi,"")
  return (
    <div className="lock-art" aria-hidden="true">
      <svg viewBox="0 0 640 176" fill="none" focusable="false">
        <defs>
          <linearGradient id={art+"-wire"}>
            <stop stopColor="#a087ff" stopOpacity="0" />
            <stop offset=".6" stopColor="#b18cff" stopOpacity=".62" />
            <stop offset="1" stopColor="#cca7ff" />
          </linearGradient>
          <radialGradient id={art+"-glow"}>
            <stop stopColor="#a879ff" stopOpacity=".85" />
            <stop offset="1" stopColor="#9358ff" stopOpacity="0" />
          </radialGradient>
          <linearGradient id={art+"-metal"} x1="276" y1="55" x2="364" y2="58" gradientUnits="userSpaceOnUse">
            <stop stopColor="#8664f1" /><stop offset=".12" stopColor="#fff" />
            <stop offset=".28" stopColor="#d3bdff" /><stop offset=".65" stopColor="white" />
            <stop offset=".88" stopColor="#ab87ff" /><stop offset="1" stopColor="#6543cb" />
          </linearGradient>
          <linearGradient id={art+"-glass"} x2=".5" y2="1">
            <stop stopColor="#eaddff" /><stop offset=".25" stopColor="#bd99ff" />
            <stop offset=".68" stopColor="#9261ff" /><stop offset="1" stopColor="#6432de" />
          </linearGradient>
          <linearGradient id={art+"-edge"} x2=".38" y2="1">
            <stop stopColor="#fff" /><stop offset=".47" stopColor="#dac6ff" />
            <stop offset="1" stopColor="#aa78ff" />
          </linearGradient>
          <linearGradient id={art+"-depth"}>
            <stop stopColor="#6335bb" /><stop offset=".13" stopColor="#ab8bff" />
            <stop offset=".45" stopColor="#6334d9" /><stop offset=".86" stopColor="#330e96" />
            <stop offset="1" stopColor="#976dff" />
          </linearGradient>
          <linearGradient id={art+"-reflex"} x2=".4" y2="1">
            <stop stopColor="white" stopOpacity=".38" />
            <stop offset="1" stopColor="white" stopOpacity=".04" />
          </linearGradient>
          <g id={art+"-traces"}>
            <path stroke={"url(#"+art+"-wire)"} d="M0 30h167l35 35h80M12 53h122l31 31h105M0 96h90l19 19h61l13-13h88M6 151h117l33-33h122M115 157h97l29-29h43M25 78h83l17 17h25M80 14h108l21 21h28" />
            <path stroke="#c29bff" strokeLinecap="round" d="M102 30h30m-12 23h10m53 31h28m-136 12h11m31 19h14m83 3h22m-77 39h15" />
            {[[202,65],[165,84],[109,115],[156,118],[212,157],[237,35]].map(([x,y]) =>
              <g key={x} transform={`translate(${x} ${y})`}>
                <circle className="spark" r="11" fill={"url(#"+art+"-glow)"} />
                <circle r="2.6" fill="#d6b8ff" stroke="#b081ff" />
              </g>
            )}
          </g>
        </defs>
        <ellipse cx="320" cy="90" rx="164" ry="92" fill={"url(#"+art+"-glow)"} opacity=".38" />
        <use href={"#"+art+"-traces"} /><use href={"#"+art+"-traces"} transform="translate(640) scale(-1 1)" />
        <ellipse cx="320" cy="150" rx="114" ry="19" fill={"url(#"+art+"-glow)"} />
        <g transform={open ? "translate(0 -4)" : undefined} strokeLinecap="round">
          <path d="M285 82V54a35 35 0 0 1 70 0v8" stroke="#9166fd" strokeWidth="18" />
          <path d="M285 82V54a35 35 0 0 1 70 0v8" stroke={"url(#"+art+"-metal)"} strokeWidth="16" />
          <path d="M281 78V54a39 39 0 0 1 78 0v6" stroke="white" strokeWidth="2.7" opacity=".74" />
        </g>
        <rect x="257" y={open ? 80 : 67} width="126" height={open ? 73 : 86} rx="19" fill={"url(#"+art+"-depth)"} stroke="#a37aff" />
        <rect x="257" y={open ? 76 : 61} width="126" height={open ? 71 : 86} rx="18" fill={"url(#"+art+"-glass)"} stroke={"url(#"+art+"-edge)"} strokeWidth="2" />
        <g transform={open ? "translate(0 15) scale(1 .92)" : undefined}>
          <path d="M261 122V79q0-14 15-14h91q11 0 12 11c-60 1-102 23-118 46Z" fill={"url(#"+art+"-reflex)"} />
          <path d="M262 87V78q0-12 14-12h39" stroke="white" strokeOpacity=".7" strokeWidth="2" strokeLinecap="round" />
          <path d="M315 104a11 11 0 1 1 10 0l3 15q.5 4-4 4h-8q-4.5 0-4-4Z" fill="#361776" stroke="#e1ccff" strokeWidth="2" />
          <path d="M312 94a8 8 0 0 1 15-3" stroke="#160c42" strokeWidth="2.5" strokeLinecap="round" />
        </g>
      </svg>
    </div>
  );
}

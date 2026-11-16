import { cn } from "@/lib/utils"

export type HeroArt = "window" | "occlusion" | "pdf"


/** Drawn stand-ins for the developer preview, in the app's tokens so they follow the theme. */
export function HeroDrawing({ art, playing, className }: { art: HeroArt; playing?: boolean; className?: string }) {
  return (
    <svg viewBox="0 0 560 315" aria-hidden className={cn("block size-full", className)} data-playing={playing || undefined} preserveAspectRatio="xMidYMid slice">
      <style>{KEYFRAMES}</style>
      {art === "window" ? <Window /> : art === "occlusion" ? <Occlusion /> : <Pdf playing={!!playing} />}
    </svg>
  )
}

const KEYFRAMES = `
@keyframes wn-reveal { 0%, 35% { opacity: 1 } 50%, 85% { opacity: 0 } 100% { opacity: 1 } }
@keyframes wn-scan { 0% { opacity: 1; transform: translateY(0) } 80% { opacity: 1; transform: translateY(200px) } 100% { opacity: 0; transform: translateY(200px) } }
@keyframes wn-pop { from { opacity: 0; transform: scale(0.8) } to { opacity: 1; transform: scale(1) } }`

const bar = (x: number, y: number, w: number, o = 0.5, h = 7) => <rect x={x} y={y} width={w} height={h} rx={h / 2} fill="var(--ink-4)" opacity={o} />

function Window() {
  return (
    <g>
      <rect x="86" y="58" width="388" height="280" rx="12" fill="var(--canvas)" stroke="var(--line)" />
      <path d="M86 70a12 12 0 0 1 12-12h80v280H98a12 12 0 0 1-12-12z" fill="var(--frame)" />
      <circle cx="104" cy="76" r="3" fill="var(--ink-4)" opacity=".55" /><circle cx="116" cy="76" r="3" fill="var(--ink-4)" opacity=".55" /><circle cx="128" cy="76" r="3" fill="var(--ink-4)" opacity=".55" />
      {[104, 126, 148, 170, 192].map((y, i) => (
        <g key={y}>
          {i === 1 ? <rect x="96" y={y - 9} width="72" height="22" rx="6" fill="var(--frame-active)" /> : null}
          <rect x="104" y={y - 2} width="8" height="8" rx="2" fill="var(--ink-4)" opacity=".7" />
          {bar(118, y - 1, i === 1 ? 38 : 28 + ((i * 11) % 22), i === 1 ? 0.8 : 0.5)}
        </g>
      ))}
      <rect x="198" y="58" width="276" height="62" rx="0" fill="var(--accent-wash)" />
      <path d="M198 120h276" stroke="var(--line)" />
      <circle cx="224" cy="124" r="15" fill="var(--canvas)" stroke="var(--line)" />
      <path d="m218 124 4 4 8-9" stroke="var(--accent)" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" fill="none" />
      <rect x="208" y="152" width="140" height="13" rx="6.5" fill="var(--ink)" opacity=".82" />
      {bar(208, 180, 238, 0.4)}{bar(208, 196, 214, 0.4)}{bar(208, 212, 226, 0.4)}
      <rect x="208" y="234" width="86" height="7" rx="3.5" fill="var(--accent)" opacity=".7" />
      {bar(208, 252, 190, 0.4)}
    </g>
  )
}

function Occlusion() {
  return (
    <g>
      <rect x="110" y="40" width="340" height="236" rx="12" fill="var(--canvas)" stroke="var(--line)" />
      <g stroke="var(--ink-4)" strokeWidth="2" fill="none" opacity=".75">
        <ellipse cx="280" cy="158" rx="84" ry="62" />
        <circle cx="262" cy="150" r="19" /><circle cx="306" cy="176" r="11" />
        <path d="M196 140h-34M364 130h38M300 218v34M282 98V78" />
      </g>
      <g fill="var(--ink-3)" opacity=".7">
        <rect x="126" y="130" width="40" height="8" rx="4" /><rect x="364" y="120" width="42" height="8" rx="4" /><rect x="268" y="256" width="52" height="8" rx="4" /><rect x="244" y="62" width="60" height="8" rx="4" />
      </g>
      <g className="[animation:wn-reveal_calc(3600ms*var(--motion-scale))_ease-in-out_infinite] motion-reduce:animate-none">
        <rect x="120" y="120" width="56" height="28" rx="6" fill="var(--accent)" />
        <text x="148" y="139" textAnchor="middle" fontSize="15" fontWeight="600" fill="var(--accent-fg)">?</text>
      </g>
      <g>
        <rect x="358" y="110" width="56" height="28" rx="6" fill="var(--accent)" />
        <text x="386" y="129" textAnchor="middle" fontSize="15" fontWeight="600" fill="var(--accent-fg)">?</text>
      </g>
    </g>
  )
}

function Pdf({ playing }: { playing: boolean }) {
  const on = (css: string) => (playing ? css : "")
  return (
    <g>
      <rect x="196" y="36" width="168" height="240" rx="8" fill="var(--canvas)" stroke="var(--line)" />
      <rect x="214" y="58" width="76" height="11" rx="5.5" fill="var(--ink)" opacity=".8" />
      {[88, 104, 120].map((y, i) => <rect key={y} x="214" y={y} width={132 - i * 14} height="7" rx="3.5" fill="var(--ink-4)" opacity=".5" />)}
      <rect x="214" y="142" width="132" height="58" rx="6" fill="var(--accent-wash)" />
      <path d="M222 188l20-22 18 12 22-26 20 18" stroke="var(--accent)" strokeWidth="2.2" fill="none" strokeLinecap="round" strokeLinejoin="round" />
      {[214, 230].map((y, i) => <rect key={y} x="214" y={y} width={118 - i * 20} height="7" rx="3.5" fill="var(--ink-4)" opacity=".5" />)}
      <rect x="214" y="252" width="40" height="7" rx="3.5" fill="var(--ink-4)" opacity=".35" />
      <g className={cn("opacity-0", on("[animation:wn-scan_calc(2400ms*var(--motion-scale))_ease-in-out_both]"))}>
        <rect x="196" y="58" width="168" height="2" fill="var(--accent)" opacity=".85" />
        <rect x="196" y="48" width="168" height="12" fill="var(--accent)" opacity=".08" />
      </g>
      <g className={cn("origin-center [transform-box:fill-box]", on("[animation:wn-pop_calc(420ms*var(--motion-scale))_var(--ease-out)_calc(1800ms*var(--motion-scale))_both]"), playing ? "opacity-0" : "")}>
        <rect x="318" y="232" width="62" height="30" rx="7" fill="var(--ink)" />
        <text x="349" y="252" textAnchor="middle" fontSize="13" fontWeight="700" letterSpacing=".04em" fill="var(--canvas)">PDF</text>
      </g>
    </g>
  )
}

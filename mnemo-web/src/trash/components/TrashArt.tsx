/** The keep rule drawn for its tip: a month page showing the number of days. */
export function KeepArt({ days }: { days: number }) {
  return (
    <svg viewBox="0 0 96 76" width="96" aria-hidden>
      <rect x="24" y="12" width="48" height="54" rx="8" className="fill-tip-art-ink" fillOpacity="0.4" />
      <path d="M24 20 a8 8 0 0 1 8 -8 h32 a8 8 0 0 1 8 8 v6 h-48 Z" className="fill-tip" />
      <rect x="35" y="7" width="4" height="10" rx="2" className="fill-tip" />
      <rect x="57" y="7" width="4" height="10" rx="2" className="fill-tip" />
      <text x="48" y="54" textAnchor="middle" className="fill-tip" fontSize="19" fontWeight="700">
        {days}
      </text>
    </svg>
  )
}

/** An empty bin with its lid and three ribs. */
export function TrashArt() {
  return (
    <svg viewBox="0 0 132 116" width="132" fill="none" aria-hidden>
      <path d="M34 30 H98 L92 104 Q91 108 87 108 H45 Q41 108 40 104 Z" className="fill-canvas stroke-ink-4" strokeWidth="1.4" />
      <rect x="26" y="20" width="80" height="10" rx="4" className="fill-frame stroke-ink-4" strokeWidth="1.4" />
      <rect x="56" y="10" width="20" height="8" rx="3" className="fill-frame stroke-ink-4" strokeWidth="1.4" />
      {[54, 66, 78].map((x) => (
        <rect key={x} x={x - 1.5} y="44" width="3" height="50" rx="1.5" className="fill-ink-4" opacity="0.6" />
      ))}
    </svg>
  )
}

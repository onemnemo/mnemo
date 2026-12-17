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

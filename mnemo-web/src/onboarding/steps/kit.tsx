/** The heading a question step opens with. */
export function Head({ title }: { title: string }) {
  return (
    <h1
      tabIndex={-1}
      className="m-0 mb-[30px] text-balance text-[34px] font-[750] leading-[1.15] tracking-[-0.025em] text-ink outline-none"
    >
      {title}
    </h1>
  )
}

import { BrandMark } from './BrandMark';

export function AuthShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[1.08fr_1fr]">
      <section className="relative overflow-hidden bg-plum-900 px-6 pb-12 pt-7 text-paper sm:px-10 lg:flex lg:flex-col lg:justify-between lg:px-14 lg:py-11">
        <div
          aria-hidden
          className="pointer-events-none absolute -right-24 -top-24 h-96 w-96 rounded-full bg-marigold/25 blur-3xl"
        />
        <div
          aria-hidden
          className="pointer-events-none absolute -bottom-32 -left-24 h-96 w-96 rounded-full bg-chilli/20 blur-3xl"
        />

        <div className="relative">
          <BrandMark />
        </div>

        <div className="relative mt-9 max-w-xl lg:mt-0">
          <h1 className="animate-rise font-display text-5xl font-semibold leading-[0.95] tracking-tight text-marigold sm:text-6xl lg:text-7xl">
            Hungry?
            <br />
            Make a wish.
          </h1>
          <p className="animate-rise-late mt-5 max-w-md text-base leading-relaxed text-paper/80">
            Tell Genie what you&apos;re craving — spicy, Jain, under ₹300, no peanuts — and it
            finds the right plate from Twiggy&apos;s kitchens, fills your cart and confirms before
            ordering.
          </p>

          <div className="mt-8 max-w-md space-y-3">
            <div className="animate-rise-late ml-auto w-fit max-w-[88%] rounded-2xl rounded-br-md bg-marigold px-4 py-2.5 text-sm font-medium text-plum-950 shadow-lg shadow-plum-950/30">
              order something spicy under ₹300, no peanuts
            </div>
            <div className="animate-rise-later w-fit max-w-[92%] rounded-2xl rounded-bl-md bg-paper/10 px-4 py-2.5 text-sm leading-relaxed text-paper/90 ring-1 ring-paper/10">
              Found a Mysore Masala Dosa at Chaat Hub 1 — ₹272, about 20 minutes away. Shall I
              order it?
            </div>
          </div>
        </div>

        <p className="relative mt-10 hidden text-xs text-paper/50 lg:block">
          Works here, or from any MCP assistant — same tools, same guardrails.
        </p>
      </section>

      <main className="flex items-center justify-center px-5 py-10 sm:px-8">{children}</main>
    </div>
  );
}

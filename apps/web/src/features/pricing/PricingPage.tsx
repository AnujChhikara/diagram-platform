import { usePageMeta } from "../../app/meta.ts";
import { AppLink } from "../../components/AppLink.tsx";

const CONTAINER = "mx-auto w-[min(1200px,calc(100%-48px))] max-[899px]:w-[calc(100%-32px)]";

export function PricingPage() {
  usePageMeta("Pricing · dg", "Free daily allowance; paid plans coming later.");

  return (
    <main id="main" className="pricing-page pb-16">
      <section className="pricing-hero pt-[72px] pb-10">
        <div className={`container ${CONTAINER}`}>
          <p className="eyebrow">Pricing</p>
          <h1 className="text-[clamp(34px,5vw,56px)] tracking-[-0.04em] mt-[10px] mb-4">Simple, honest pricing.</h1>
          <p className="lead">
            Every account starts with a real daily allowance. Paid plans with higher limits are coming later.
          </p>
        </div>
      </section>

      <section className={`container pricing-grid ${CONTAINER} grid grid-cols-2 gap-5 max-w-[880px] max-[640px]:grid-cols-1`} aria-labelledby="plans-title">
        <h2 id="plans-title" className="visually-hidden">Plans</h2>
        <article className="pricing-card pricing-card-free p-7 border border-[var(--border-strong)] rounded-2xl bg-[var(--surface)] grid gap-3.5 content-start shadow-[var(--shadow-sm,0_2px_8px_rgba(0,0,0,0.06))]">
          <p className="pricing-name text-sm font-semibold uppercase tracking-[0.08em] text-[var(--text-muted)] m-0">Free</p>
          <p className="pricing-price text-[32px] font-bold m-0 tracking-[-0.03em]">Included</p>
          <ul className="pricing-features list-none m-0 p-0 grid gap-2 text-[var(--text)] text-[15px] [&>li]:before:content-['✓_'] [&>li]:before:text-[var(--text-muted)]">
            <li>20 new diagrams per day</li>
            <li>1000 saved edits per day</li>
            <li>All diagram kinds</li>
            <li>Editor, exports and sharing</li>
          </ul>
          <AppLink className="btn btn-primary" href="/editor">
            Start in the editor
          </AppLink>
        </article>
        <article className="pricing-card pricing-card-paid p-7 border border-[var(--border)] rounded-2xl bg-[var(--surface)] grid gap-3.5 content-start">
          <p className="pricing-name text-sm font-semibold uppercase tracking-[0.08em] text-[var(--text-muted)] m-0">Paid</p>
          <p className="pricing-price text-[32px] font-bold m-0 tracking-[-0.03em]">Coming later</p>
          <ul className="pricing-features list-none m-0 p-0 grid gap-2 text-[var(--text)] text-[15px] [&>li]:before:content-['✓_'] [&>li]:before:text-[var(--text-muted)]">
            <li>Higher daily allowances</li>
            <li>Team workspaces</li>
            <li>Planned publishing destinations</li>
          </ul>
          <p className="pricing-note text-[var(--text-muted)] text-[13.5px] m-0">No checkout or invented prices yet. Paid tiers will be announced when ready.</p>
          <AppLink className="btn" href="/account">
            View your allowance
          </AppLink>
        </article>
      </section>
    </main>
  );
}
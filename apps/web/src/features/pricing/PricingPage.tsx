import { usePageMeta } from "../../app/meta.ts";
import { AppLink } from "../../components/AppLink.tsx";

const CONTAINER = "mx-auto w-[min(1120px,calc(100%-48px))] max-[899px]:w-[calc(100%-32px)]";

const COMPARISON_ROWS = [
  { feature: "Daily saved diagram creation", free: "20 newly saved / day", contact: "Custom, by agreement" },
  { feature: "Daily saved edits", free: "1,000 saved edits / day", contact: "Custom, by agreement" },
  { feature: "Diagram kinds & models", free: "All kinds & reusable models", contact: "All kinds & reusable models" },
  { feature: "Editor, preview & exports", free: "Full editor, live validation, SVG/PNG", contact: "Full editor, live validation, SVG/PNG" },
  { feature: "External agents & MCP workflow", free: "Included (bring your own model)", contact: "Included + workflow consultation" },
  { feature: "Team workspaces & roles", free: "Included", contact: "Included + rollout guidance" },
  { feature: "Storage allowances", free: "Standard allowance", contact: "Tailored storage terms" },
  { feature: "Support arrangements", free: "Documentation & guides", contact: "Direct channel by agreement" },
];

export function PricingSection() {
  return (
    <div className="pricing-section-container pb-20">
      <section className="pricing-hero pt-16 pb-12">
        <div className={CONTAINER}>
          <div className="flex flex-wrap items-center justify-between gap-6">
            <div className="max-w-[640px]">
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)] m-0 mb-3">Pricing &amp; capacity</p>
              <h2 className="text-[clamp(32px,4.5vw,52px)] font-bold tracking-[-0.035em] leading-[1.08] text-[var(--text)] m-0 mb-4">
                Start with an idea.<br />Grow at your pace.
              </h2>
              <p className="text-[17px] leading-relaxed text-[var(--text-muted)] m-0">
                Every account receives a generous daily allowance resetting at midnight UTC. When you need custom volume, tailored storage, or dedicated onboarding, we shape limits together.
              </p>
            </div>
            <svg aria-hidden="true" className="w-32 h-32 opacity-35 max-md:hidden shrink-0" viewBox="0 0 120 120" fill="none" stroke="currentColor">
              <circle cx="60" cy="60" r="44" strokeWidth="1.5" strokeDasharray="4 4" />
              <circle cx="60" cy="24" r="6" fill="currentColor" />
              <circle cx="28" cy="78" r="6" fill="currentColor" />
              <circle cx="92" cy="78" r="6" fill="currentColor" />
              <path d="M60 24L28 78M60 24L92 78M28 78L92 78" strokeWidth="1.5" />
            </svg>
          </div>
        </div>
      </section>

      <section className={`pricing-grid ${CONTAINER} grid grid-cols-2 gap-6 max-[760px]:grid-cols-1`} aria-labelledby="plans-title">
        <h3 id="plans-title" className="visually-hidden">Available Plans</h3>

        <article className="pricing-card pricing-card-free p-8 border border-[var(--border)] rounded-2xl bg-[var(--surface)] flex flex-col justify-between shadow-[var(--shadow-sm,0_2px_8px_rgba(0,0,0,0.04))]">
          <div>
            <div className="flex items-baseline justify-between mb-2">
              <h3 className="text-xl font-bold tracking-tight text-[var(--text)] m-0">Free</h3>
              <span className="text-xs font-medium text-[var(--text-muted)] uppercase tracking-wider">Included</span>
            </div>
            <p className="text-[34px] font-extrabold tracking-[-0.04em] text-[var(--text)] m-0 mb-1">$0</p>
            <p className="text-sm text-[var(--text-muted)] m-0 mb-6">Free to start · Resets daily at midnight UTC</p>
            <ul className="list-none m-0 p-0 grid gap-3 text-[14.5px] text-[var(--text)]">
              <li className="flex items-start gap-2.5"><span className="text-[var(--text-muted)] font-semibold select-none">✓</span><span><strong>20 newly saved</strong> diagrams per day</span></li>
              <li className="flex items-start gap-2.5"><span className="text-[var(--text-muted)] font-semibold select-none">✓</span><span><strong>1,000 saved edits</strong> per day</span></li>
              <li className="flex items-start gap-2.5"><span className="text-[var(--text-muted)] font-semibold select-none">✓</span><span>All diagram kinds, reusable models &amp; templates</span></li>
              <li className="flex items-start gap-2.5"><span className="text-[var(--text-muted)] font-semibold select-none">✓</span><span>Full text editor, live validation, SVG/PNG exports</span></li>
              <li className="flex items-start gap-2.5"><span className="text-[var(--text-muted)] font-semibold select-none">✓</span><span>Team workspaces, member roles &amp; URL sharing</span></li>
              <li className="flex items-start gap-2.5"><span className="text-[var(--text-muted)] font-semibold select-none">✓</span><span>External agent &amp; MCP workflow (bring own model)</span></li>
            </ul>
          </div>
          <div className="mt-8 pt-6 border-t border-[var(--border-subtle,var(--border))] flex flex-col gap-2.5">
            <AppLink className="btn btn-primary w-full h-12 inline-flex items-center justify-center font-medium rounded-lg" href="/editor">
              Start in the editor
            </AppLink>
            <p className="text-xs text-center text-[var(--text-muted)] m-0">
              Start free. No payment details needed.
            </p>
          </div>
        </article>

        <article className="pricing-card pricing-card-paid pricing-card-contact p-8 border border-[var(--text)] rounded-2xl bg-[var(--text)] text-[var(--bg)] flex flex-col justify-between shadow-md">
          <div>
            <div className="flex items-baseline justify-between mb-2">
              <h3 className="text-xl font-bold tracking-tight text-[var(--bg)] m-0">Contact</h3>
              <span className="text-xs font-semibold text-[var(--bg)] opacity-80 uppercase tracking-wider">Tailored scope</span>
            </div>
            <p className="text-[34px] font-extrabold tracking-[-0.04em] text-[var(--bg)] m-0 mb-1">Let’s talk</p>
            <p className="text-sm text-[var(--bg)] opacity-80 m-0 mb-6">Limits, support and scope are agreed with you by email.</p>
            <p className="text-xs font-semibold uppercase tracking-wider text-[var(--bg)] opacity-70 m-0 mb-3">Everything in Free, plus options to discuss:</p>
            <ul className="list-none m-0 p-0 grid gap-3 text-[14.5px] text-[var(--bg)] opacity-95">
              <li className="flex items-start gap-2.5"><span className="font-bold select-none">+</span><span>Higher daily diagram creation and edit allowances</span></li>
              <li className="flex items-start gap-2.5"><span className="font-bold select-none">+</span><span>Larger storage allowances for extensive libraries</span></li>
              <li className="flex items-start gap-2.5"><span className="font-bold select-none">+</span><span>Team rollout &amp; workflow onboarding assistance</span></li>
              <li className="flex items-start gap-2.5"><span className="font-bold select-none">+</span><span>Priority support and direct channel arrangements</span></li>
              <li className="flex items-start gap-2.5"><span className="font-bold select-none">+</span><span>Discuss custom integrations and architecture workflows</span></li>
            </ul>
          </div>
          <div className="mt-8 pt-6 border-t border-[color-mix(in_srgb,var(--bg)_20%,transparent)] flex flex-col gap-2.5">
            <a className="btn bg-[var(--bg)] text-[var(--text)] hover:opacity-90 w-full h-12 inline-flex items-center justify-center font-medium rounded-lg transition-opacity no-underline" href="mailto:anuj.dev.in@gmail.com?subject=dg%20Contact%20plan">
              Contact Anuj
            </a>
            <p className="text-xs text-center text-[var(--bg)] opacity-75 m-0">
              or write directly to <a href="mailto:anuj.dev.in@gmail.com" className="text-[var(--bg)] underline font-medium">anuj.dev.in@gmail.com</a>
            </p>
          </div>
        </article>
      </section>

      <section className={`${CONTAINER} mt-16`} aria-labelledby="comparison-heading">
        <h3 id="comparison-heading" className="text-2xl font-bold tracking-tight mb-6 text-[var(--text)]">Detailed comparison</h3>
        <div className="overflow-x-auto border border-[var(--border)] rounded-xl bg-[var(--surface)]">
          <table className="w-full min-w-[640px] text-left text-sm border-collapse">
            <thead>
              <tr className="border-b border-[var(--border)] bg-[var(--surface-muted,transparent)] text-[var(--text-muted)]">
                <th scope="col" className="py-3.5 px-5 font-semibold">Capability</th>
                <th scope="col" className="py-3.5 px-5 font-semibold w-1/3">Free</th>
                <th scope="col" className="py-3.5 px-5 font-semibold w-1/3">Contact</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)] text-[var(--text)]">
              {COMPARISON_ROWS.map((row) => (
                <tr key={row.feature} className="hover:bg-[var(--surface-hover,transparent)]">
                  <th scope="row" className="py-3.5 px-5 font-normal">{row.feature}</th>
                  <td className="py-3.5 px-5 text-[var(--text-muted)]">{row.free}</td>
                  <td className="py-3.5 px-5 font-medium">{row.contact}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className={`${CONTAINER} mt-16 max-w-[880px]`} aria-labelledby="faq-heading">
        <h3 id="faq-heading" className="text-2xl font-bold tracking-tight mb-6 text-[var(--text)]">Frequently asked questions</h3>
        <div className="grid gap-3">
          <details className="border border-[var(--border)] rounded-xl p-4 bg-[var(--surface)] text-[var(--text)]">
            <summary className="font-medium select-none cursor-pointer">How do the daily limits work?</summary>
            <p className="text-sm text-[var(--text-muted)] mt-3 leading-relaxed mb-0">
              Each account can save up to 20 newly created diagrams and 1,000 saved revisions per day. Allowances reset every day at midnight UTC. Editing in memory, viewing live previews, and exporting SVG/PNG files do not consume your creation quota. Request rate limits still apply.
            </p>
          </details>
          <details className="border border-[var(--border)] rounded-xl p-4 bg-[var(--surface)] text-[var(--text)]">
            <summary className="font-medium select-none cursor-pointer">Does dg provide built-in AI credits or models?</summary>
            <p className="text-sm text-[var(--text-muted)] mt-3 leading-relaxed mb-0">
              No. dg does not charge for or sell AI tokens. When you use external coding agents or the Model Context Protocol (MCP) server, the agent runs against your own chosen AI model, keys, or local service.
            </p>
          </details>
          <details className="border border-[var(--border)] rounded-xl p-4 bg-[var(--surface)] text-[var(--text)]">
            <summary className="font-medium select-none cursor-pointer">How do we arrange higher allowances or bespoke terms?</summary>
            <p className="text-sm text-[var(--text-muted)] mt-3 leading-relaxed mb-0">
              Email <a href="mailto:anuj.dev.in@gmail.com" className="text-[var(--text)] underline">anuj.dev.in@gmail.com</a> with your expected team size and daily volume. Limits, support arrangements, and custom workflows are agreed individually without automated checkout.
            </p>
          </details>
        </div>
      </section>
    </div>
  );
}

export function PricingPage() {
  usePageMeta("Pricing · dg", "Honest limits for every account, with bespoke terms and tailored limits available on request.");
  return (
    <main id="main" className="pricing-page pb-20">
      <PricingSection />
    </main>
  );
}

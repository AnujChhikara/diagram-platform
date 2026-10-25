import { usePageMeta } from "../../app/meta.ts";
import { AppLink } from "../../components/AppLink.tsx";
import "./pricing.css";

export function PricingPage() {
  usePageMeta("Pricing · dg", "Free daily allowance; paid plans coming later.");

  return (
    <main id="main" className="pricing-page">
      <section className="pricing-hero">
        <div className="container">
          <p className="eyebrow">Pricing</p>
          <h1>Simple, honest pricing.</h1>
          <p className="lead">
            Every account starts with a real daily allowance. Paid plans with higher limits are coming later.
          </p>
        </div>
      </section>

      <section className="container pricing-grid" aria-labelledby="plans-title">
        <h2 id="plans-title" className="visually-hidden">Plans</h2>
        <article className="pricing-card pricing-card-free">
          <p className="pricing-name">Free</p>
          <p className="pricing-price">Included</p>
          <ul className="pricing-features">
            <li>20 new diagrams per day</li>
            <li>1000 saved edits per day</li>
            <li>All diagram kinds</li>
            <li>Editor, exports and sharing</li>
          </ul>
          <AppLink className="btn btn-primary" href="/editor">
            Start in the editor
          </AppLink>
        </article>
        <article className="pricing-card pricing-card-paid">
          <p className="pricing-name">Paid</p>
          <p className="pricing-price">Coming later</p>
          <ul className="pricing-features">
            <li>Higher daily allowances</li>
            <li>Team workspaces</li>
            <li>Planned publishing destinations</li>
          </ul>
          <p className="pricing-note">No checkout or invented prices yet. Paid tiers will be announced when ready.</p>
          <AppLink className="btn" href="/account">
            View your allowance
          </AppLink>
        </article>
      </section>
    </main>
  );
}

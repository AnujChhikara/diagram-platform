import { useLocation } from "react-router-dom";
import { paths } from "../app/paths.ts";
import { useAnalyticsConsent, saveAnalyticsConsent } from "../app/journey.ts";
import { AppLink } from "./AppLink.tsx";
import { toast } from "../shared/ui.ts";

/**
 * The opt-in prompt for product analytics. It is non-modal and never steals
 * focus; it sits quietly at the end of the reading order so the page stays
 * usable while it waits. It only appears while the choice is undecided —
 * once a choice is stored (in any tab) it never reappears, and the choice stays
 * changeable on the privacy page forever.
 */
export function ConsentBanner() {
  const consent = useAnalyticsConsent();
  const location = useLocation();
  if (consent !== null) return null;
  // The privacy page carries the same controls, so the prompt steps aside there.
  if (location.pathname === paths.privacy) return null;

  const choose = (value: boolean): void => {
    saveAnalyticsConsent(value);
    toast(value
      ? "Analytics on. Thank you — page views and diagram milestones are now tracked."
      : "Analytics declined. Nothing is tracked.");
  };

  return (
    <div className="consent-banner fixed inset-x-0 bottom-4 z-40 flex justify-center px-4 pointer-events-none motion-safe:animate-none">
      <aside
        className="consent-panel pointer-events-auto grid gap-3 justify-items-start w-[min(560px,calc(100%-32px))] p-6 border border-[var(--border)] rounded-[var(--radius-lg)] bg-[var(--surface)] shadow-[var(--shadow)]"
        role="region"
        aria-label="Product analytics consent"
      >
        <h2 className="m-0 text-[17px] font-semibold tracking-[-0.01em]">Help improve dg with small product analytics?</h2>
        <p className="m-0 text-[color:var(--text-muted)] text-[13.5px] leading-[1.55]">
          If you allow, dg sends PostHog page views (plain page names, never addresses, queries or file names) and milestone
          events such as opened the editor, created, saved or exported a diagram, tagged with a generic kind, format or failure
          reason. Every event is tagged only with pseudonymous identifiers: a random browser id PostHog generates for this
          browser, and, once you sign in, your opaque dg account id — never your name, email or a real identity. No diagram
          content, no personal details. Declining keeps today's behaviour: nothing is tracked.
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <button className="btn btn-primary min-h-[44px] px-4" type="button" onClick={() => choose(true)}>
            Allow analytics
          </button>
          <button className="btn min-h-[44px] px-4" type="button" onClick={() => choose(false)}>
            Decline
          </button>
          <AppLink className="text-[var(--text-muted)] underline hover:text-[var(--text)]" href={paths.privacy}>
            Privacy notice
          </AppLink>
        </div>
      </aside>
    </div>
  );
}

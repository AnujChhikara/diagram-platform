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
    <div className="consent-banner fixed bottom-0 right-0 z-40 w-full p-4 pb-[calc(16px+env(safe-area-inset-bottom))] pointer-events-none flex justify-end motion-safe:animate-none">
      <aside
        className="consent-panel pointer-events-auto flex flex-col gap-4 w-full max-w-[640px] p-6 border border-[var(--border)] rounded-[var(--radius-lg)] bg-[var(--surface)] shadow-[var(--shadow)] md:flex-row md:items-end md:justify-between"
        role="region"
        aria-label="Product analytics consent"
      >
        <div className="grid gap-3 min-w-0">
          <h2 className="m-0 text-[17px] font-semibold tracking-[-0.01em]">Help improve dg with optional product analytics?</h2>
          <p className="m-0 text-[color:var(--text-muted)] text-[13.5px] leading-[1.55]">
            Optional product analytics only: page views and diagram milestones, tagged with generic kinds. No diagram
            content or personal details. Declining keeps everything untracked.
          </p>
          <AppLink className="text-[var(--text-muted)] underline hover:text-[var(--text)]" href={paths.privacy}>
            Privacy notice
          </AppLink>
        </div>
        <div className="flex items-center justify-end gap-3 shrink-0">
          <button className="btn min-h-[44px] px-4" type="button" onClick={() => choose(false)}>
            Decline
          </button>
          <button className="btn btn-primary min-h-[44px] px-4" type="button" onClick={() => choose(true)}>
            Allow analytics
          </button>
        </div>
      </aside>
    </div>
  );
}
import { useAnalyticsConsent, saveAnalyticsConsent } from "../app/journey.ts";
import { toast } from "../shared/ui.ts";

/**
 * The change-later control for product analytics. A native two-radio choice, so
 * screen readers announce the group, the labels and (through `aria-live`) the
 * current answer. The choice applies immediately; a toast confirms it.
 */
export function AnalyticsChoice() {
  const consent = useAnalyticsConsent();

  const choose = (value: boolean): void => {
    saveAnalyticsConsent(value);
    toast(value
      ? "Analytics on. Thank you — page views and diagram milestones are now tracked."
      : "Analytics declined. Nothing is tracked.");
  };

  return (
    <fieldset
      className="analytics-choice w-[min(560px,100%)] grid gap-3 p-5 border border-[var(--border)] rounded-[var(--radius-lg)] bg-[var(--surface)] m-0"
    >
      <legend className="text-[15px] font-semibold tracking-tight px-1">Product analytics</legend>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-2" role="radiogroup" aria-label="Product analytics preference">
        <label className="flex items-center gap-2.5 min-h-[44px] px-1 cursor-pointer">
          <input
            className="flex-none w-[18px] h-[18px] m-0 accent-[var(--accent)]"
            type="radio"
            name="dg-consent"
            value="allow"
            checked={consent === true}
            onChange={() => choose(true)}
          />
          <span className="text-[var(--text)] text-[14px]">Allow analytics</span>
        </label>
        <label className="flex items-center gap-2.5 min-h-[44px] px-1 cursor-pointer">
          <input
            className="flex-none w-[18px] h-[18px] m-0 accent-[var(--accent)]"
            type="radio"
            name="dg-consent"
            value="decline"
            checked={consent === false}
            onChange={() => choose(false)}
          />
          <span className="text-[var(--text)] text-[14px]">Decline</span>
        </label>
      </div>
      <p className="analytics-choice-status m-0 text-[color:var(--text-muted)] text-[13px] leading-[1.5]" aria-live="polite">
        {consent === null
          ? "No choice saved yet. Nothing is tracked until you choose Allow or Decline."
          : consent
            ? "Analytics is on. Change it here whenever you like."
            : "Analytics is off. Change it here whenever you like."}
      </p>
      <p className="m-0 text-[color:var(--text-faint)] text-[12.5px] leading-[1.5]">
        The choice is remembered in this browser on its own; it is not part of your account.
      </p>
    </fieldset>
  );
}

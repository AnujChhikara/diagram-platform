/**
 * Journey wiring that needs React: page views and identity sync in one place
 * (called once, from `App`), plus the consent state that the banner, the
 * privacy-page settings and any future surface can share.
 */
import { useEffect, useRef, useSyncExternalStore } from "react";
import { useLocation } from "react-router-dom";
import { getAnalyticsConsent, setAnalyticsConsent, syncAnalyticsUser } from "../shared/analytics.ts";
import {
  clearSignInFlag,
  journeyRoute,
  takeSignInFlag,
  trackPageView,
  trackSignInSucceeded,
} from "../shared/journey.ts";
import { useSessionState } from "./session.ts";

const CONSENT_CHANGE = "dg:analytics-consent-change";

function subscribeToConsent(callback: () => void): () => void {
  // Same-tab changes announce themselves; cross-tab changes arrive as storage
  // events, and a fresh read of the consent state is cheap on either.
  const listener = (): void => callback();
  window.addEventListener("storage", listener);
  window.addEventListener(CONSENT_CHANGE, listener);
  return () => {
    window.removeEventListener("storage", listener);
    window.removeEventListener(CONSENT_CHANGE, listener);
  };
}

export function useAnalyticsConsent(): boolean | null {
  return useSyncExternalStore(subscribeToConsent, getAnalyticsConsent);
}

/** Store the choice and let every subscriber (including other tabs) know. */
export function saveAnalyticsConsent(value: boolean): void {
  setAnalyticsConsent(value);
  window.dispatchEvent(new Event(CONSENT_CHANGE));
}

/**
 * Page views plus the account side of the journey.
 *
 * Page views: one event per history entry, reduced to a named static route;
 * token-bearing, dynamic, legacy and unknown paths never produce one. An entry
 * seen while the choice was undecided or declined is sent once Allow is stored
 * later, so opting in from the banner still counts the page behind it.
 *
 * Sign-in: the OAuth round trip is a full navigation, so success is detected by
 * the pending marker the sign-in links set when clicked. `syncAnalyticsUser`
 * follows the resolved account id on every identity change (including on load
 * and sign-out). A transient session status — pending, or an error while
 * fetching the session — is not an identity change: the previously synced
 * account is retained until the session explicitly resolves to signed-out.
 * Only when this tab already knew it was signed out — or the
 * marker says a redirect came back — does the succeeded event fire, so a page
 * load that merely finds an existing session is not a "sign-in succeeded".
 */
export function useJourney(): void {
  const location = useLocation();
  const session = useSessionState();
  const consent = useAnalyticsConsent();
  const sentViewKey = useRef<string | null>(null);
  const identity = useRef<string | null | undefined>(undefined);
  const sawSignedOut = useRef(false);
  const userId = session.status === "signed-in" ? session.user.id : null;

  useEffect(() => {
    // One view per history entry, sent only while the choice is Allow. An entry
    // seen before Allow — typically the landing page behind the banner — stays
    // unmarked here, so the same entry's view is sent the moment the choice is
    // stored in this or any other tab (both switch `consent`).
    const route = journeyRoute(location.pathname);
    if (!route) return;
    if (sentViewKey.current === location.key) return;
    if (consent !== true) return;
    sentViewKey.current = location.key;
    trackPageView(route);
  }, [consent, location.key, location.pathname]);

  useEffect(() => {
    // Pending and error are transient: they say nothing about identity, so the
    // previously synced id is retained; an explicit signed-out resolution is
    // the only reset path.
    if (session.status === "pending" || session.status === "error") return;
    if (session.status === "signed-out") sawSignedOut.current = true;
    if (identity.current === undefined) {
      identity.current = userId;
      if (userId !== null) {
        syncAnalyticsUser(userId);
        if (takeSignInFlag()) trackSignInSucceeded();
        return;
      }
      clearSignInFlag();
      syncAnalyticsUser(null);
      return;
    }
    if (identity.current === userId) return;
    identity.current = userId;
    syncAnalyticsUser(userId);
    if (userId !== null && sawSignedOut.current) trackSignInSucceeded();
  }, [session.status, userId]);
}

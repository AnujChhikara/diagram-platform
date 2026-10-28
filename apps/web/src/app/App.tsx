import { lazy, Suspense, useEffect } from "react";
import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import { PageBoundary } from "../components/PageBoundary.tsx";
import { RouteSkeleton } from "../components/Loading.tsx";
import { Header } from "../components/Header.tsx";
import { Footer } from "../components/Footer.tsx";
import { Notifications } from "../components/Notifications.tsx";
import { paths } from "./paths.ts";
import { useSessionReconciler } from "./session.ts";
import { useJourney } from "./journey.ts";
import { ConsentBanner } from "../components/ConsentBanner.tsx";

const HomePage = lazy(() => import("../features/home/HomePage.tsx").then((m) => ({ default: m.HomePage })));
const DocsPage = lazy(() => import("../features/docs/DocsPage.tsx").then((m) => ({ default: m.DocsPage })));
const AgentsPage = lazy(() => import("../features/agents/AgentsPage.tsx").then((m) => ({ default: m.AgentsPage })));
const TemplatesPage = lazy(() => import("../features/templates/TemplatesPage.tsx").then((m) => ({ default: m.TemplatesPage })));
const IntegrationsPage = lazy(() => import("../features/integrations/IntegrationsPage.tsx").then((m) => ({ default: m.IntegrationsPage })));
const DiagramsPage = lazy(() => import("../features/diagrams/DiagramsPage.tsx").then((m) => ({ default: m.DiagramsPage })));
const AccountPage = lazy(() => import("../features/account/AccountPage.tsx").then((m) => ({ default: m.AccountPage })));
const TeamsPage = lazy(() => import("../features/teams/TeamsPage.tsx").then((m) => ({ default: m.TeamsPage })));
const SharePage = lazy(() => import("../features/share/SharePage.tsx").then((m) => ({ default: m.SharePage })));
const EmbedPage = lazy(() => import("../features/share/EmbedPage.tsx").then((m) => ({ default: m.EmbedPage })));
const ManagedDeliveryViewer = lazy(() => import("../features/share/ManagedDeliveryViewer.tsx").then((m) => ({ default: m.ManagedDeliveryViewer })));
const PrivateViewPage = lazy(() => import("../features/share/PrivateViewPage.tsx").then((m) => ({ default: m.PrivateViewPage })));
const PublishingPage = lazy(() => import("../features/publishing/PublishingPage.tsx").then((m) => ({ default: m.PublishingPage })));
const EditorPage = lazy(() => import("../features/editor/EditorPage.tsx").then((m) => ({ default: m.EditorPage })));
const NotFoundPage = lazy(() => import("../features/misc/NotFoundPage.tsx").then((m) => ({ default: m.NotFoundPage })));
const PrivacyPage = lazy(() => import("../features/help/HelpPages.tsx").then((m) => ({ default: m.PrivacyPage })));
const SupportPage = lazy(() => import("../features/help/HelpPages.tsx").then((m) => ({ default: m.SupportPage })));

/** An old `.html` link lands on the canonical path, query and hash intact. */
function LegacyRedirect({ to }: { to: string }) {
  const location = useLocation();
  return <Navigate to={{ pathname: to, search: location.search, hash: location.hash }} replace />;
}

function ScrollToHash() {
  const { pathname, hash } = useLocation();
  useEffect(() => {
    if (!hash) {
      window.scrollTo(0, 0);
      return;
    }
    let id: string;
    try { id = decodeURIComponent(hash.slice(1)); } catch { return; }
    const scroll = (): boolean => {
      const element = document.getElementById(id);
      if (!element) return false;
      element.scrollIntoView();
      return true;
    };
    if (scroll()) return;
    const observer = new MutationObserver(() => { if (scroll()) observer.disconnect(); });
    observer.observe(document.getElementById("root") ?? document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [pathname, hash]);
  return null;
}

export function App() {
  useSessionReconciler();
  useJourney();
  const location = useLocation();
  const embedded = /^\/embed\/[\w-]+$/.test(location.pathname) || /^\/p\/[\w-]{43}$/.test(location.pathname) || /^\/deliveries\/[0-9a-f-]{36}\/view$/.test(location.pathname);
  const showHeader = !embedded;
  const showFooter = !embedded && (location.pathname.replace(/\/+$/, "") || "/") === paths.home;
  return (
    <>
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      {showHeader ? <Header /> : null}
      {!embedded ? <ConsentBanner /> : null}
      <ScrollToHash />
      <PageBoundary key={location.pathname}>
      <Suspense fallback={<RouteSkeleton />}>
        <Routes>
          <Route path={paths.home} element={<HomePage />} />
          <Route path={paths.docs} element={<DocsPage />} />
          <Route path={paths.agents} element={<AgentsPage />} />
          <Route path={paths.templates} element={<TemplatesPage />} />
          <Route path={paths.integrations} element={<IntegrationsPage />} />
          <Route path={paths.pricing} element={<Navigate to="/#pricing" replace />} />
          <Route path={paths.privacy} element={<PrivacyPage />} />
          <Route path={paths.support} element={<SupportPage />} />
          <Route path={paths.diagrams} element={<DiagramsPage />} />
          <Route path={paths.account} element={<AccountPage />} />
          <Route path={paths.teams} element={<TeamsPage />} />
          <Route path="/diagrams/:id/publishing" element={<PublishingPage />} />
          <Route path="/embed/:token" element={<EmbedPage />} />
          <Route path="/p/:token" element={<ManagedDeliveryViewer />} />
          <Route path="/deliveries/:id/view" element={<ManagedDeliveryViewer />} />
          <Route path="/s/:token" element={<SharePage />} />
          <Route path="/view/:id" element={<PrivateViewPage />} />
          <Route path={paths.editor} element={<EditorPage />} />
          <Route path="/index.html" element={<LegacyRedirect to={paths.home} />} />
          <Route path="/editor.html" element={<LegacyRedirect to={paths.editor} />} />
          <Route path="/docs.html" element={<LegacyRedirect to={paths.docs} />} />
          <Route path="/agents.html" element={<LegacyRedirect to={paths.agents} />} />
          <Route path="/diagrams.html" element={<LegacyRedirect to={paths.diagrams} />} />
          <Route path="/account.html" element={<LegacyRedirect to={paths.account} />} />
          <Route path="/teams.html" element={<LegacyRedirect to={paths.teams} />} />
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </Suspense>
      </PageBoundary>
      {showFooter ? <Footer /> : null}
      <Notifications />
    </>
  );
}

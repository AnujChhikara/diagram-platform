import { lazy, Suspense, useEffect } from "react";
import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import { PageBoundary } from "../components/PageBoundary.tsx";
import { RouteSkeleton } from "../components/Loading.tsx";
import { Header } from "../components/Header.tsx";
import { Footer } from "../components/Footer.tsx";
import { Notifications } from "../components/Notifications.tsx";
import { paths } from "./paths.ts";

const HomePage = lazy(() => import("../features/home/HomePage.tsx").then((m) => ({ default: m.HomePage })));
const EditorPage = lazy(() => import("../features/editor/EditorPage.tsx").then((m) => ({ default: m.EditorPage })));
const DocsPage = lazy(() => import("../features/docs/DocsPage.tsx").then((m) => ({ default: m.DocsPage })));
const AgentsPage = lazy(() => import("../features/agents/AgentsPage.tsx").then((m) => ({ default: m.AgentsPage })));
const TemplatesPage = lazy(() => import("../features/templates/TemplatesPage.tsx").then((m) => ({ default: m.TemplatesPage })));
const PrivacyPage = lazy(() => import("../features/help/HelpPages.tsx").then((m) => ({ default: m.PrivacyPage })));
const NotFoundPage = lazy(() => import("../features/misc/NotFoundPage.tsx").then((m) => ({ default: m.NotFoundPage })));

/** Redirect legacy paths while preserving query string and hash. */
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
    try {
      id = decodeURIComponent(hash.slice(1));
    } catch {
      return;
    }
    const scroll = (): boolean => {
      const element = document.getElementById(id);
      if (!element) return false;
      element.scrollIntoView();
      return true;
    };
    if (scroll()) return;
    const observer = new MutationObserver(() => {
      if (scroll()) observer.disconnect();
    });
    observer.observe(document.getElementById("root") ?? document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [pathname, hash]);
  return null;
}

export function App() {
  const location = useLocation();
  const normalizedPath = location.pathname.replace(/\/+$/, "") || "/";
  const showFooter = normalizedPath === paths.home;

  return (
    <>
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <Header />
      <ScrollToHash />
      <PageBoundary key={location.pathname}>
        <Suspense fallback={<RouteSkeleton />}>
          <Routes>
            <Route path={paths.home} element={<HomePage />} />
            <Route path={paths.editor} element={<EditorPage />} />
            <Route path={paths.docs} element={<DocsPage />} />
            <Route path={paths.agents} element={<AgentsPage />} />
            <Route path={paths.templates} element={<TemplatesPage />} />
            <Route path={paths.privacy} element={<PrivacyPage />} />
            <Route path="/diagrams" element={<LegacyRedirect to={paths.editor} />} />
            <Route path="/index.html" element={<LegacyRedirect to={paths.home} />} />
            <Route path="/editor.html" element={<LegacyRedirect to={paths.editor} />} />
            <Route path="/diagrams.html" element={<LegacyRedirect to={paths.editor} />} />
            <Route path="/docs.html" element={<LegacyRedirect to={paths.docs} />} />
            <Route path="/agents.html" element={<LegacyRedirect to={paths.agents} />} />
            <Route path="/templates.html" element={<LegacyRedirect to={paths.templates} />} />
            <Route path="/privacy.html" element={<LegacyRedirect to={paths.privacy} />} />
            <Route path="*" element={<NotFoundPage />} />
          </Routes>
        </Suspense>
      </PageBoundary>
      {showFooter ? <Footer /> : null}
      <Notifications />
    </>
  );
}

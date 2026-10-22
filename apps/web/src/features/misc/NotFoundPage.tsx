import { AppLink } from "../../components/AppLink.tsx";
import { usePageMeta } from "../../app/meta.ts";

export function NotFoundPage() {
  usePageMeta("Page not found · dg");
  return (
    <main id="main" className="container">
      <div className="gate-panel" data-state="not-found">
        <h1 className="gate-title">There is no page here</h1>
        <p className="gate-lead">The address may be mistyped, or the page may have moved.</p>
        <AppLink className="btn btn-primary" href="/">
          Go to dg
        </AppLink>
      </div>
    </main>
  );
}

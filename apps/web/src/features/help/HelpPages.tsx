import { usePageMeta } from "../../app/meta.ts";
import { AppLink } from "../../components/AppLink.tsx";
import { AnalyticsChoice } from "../../components/AnalyticsChoice.tsx";

export function PrivacyPage() {
  usePageMeta(
    "Privacy Notice - dg",
    "Privacy notice for dg, operated by Anuj Chhikara."
  );

  return (
    <main id="main" className="mx-auto w-[min(1520px,calc(100%-48px))] max-[640px]:w-[calc(100%-32px)] py-12 md:py-16 text-[var(--text)]">
      <div className="max-w-[75ch] space-y-10 leading-[1.65]">
        <header className="space-y-3">
          <p className="font-[var(--font-mono)] text-xs uppercase tracking-wider text-[var(--text-muted)]">
            Privacy
          </p>
          <h1 className="text-3xl sm:text-4xl font-bold tracking-tight">Privacy Notice</h1>
          <p className="text-sm text-[var(--text-muted)]">Last updated: October 27, 2026</p>
        </header>

        <section className="space-y-3">
          <h2 className="text-xl font-semibold tracking-tight">Operator &amp; Overview</h2>
          <p>
            dg is operated by Anuj Chhikara. You can reach out directly with privacy-related questions or data requests at{" "}
            <a className="text-[var(--text)] underline hover:text-[var(--text-muted)]" href="mailto:anuj.dev.in@gmail.com">
              anuj.dev.in@gmail.com
            </a>
            . This document is an operational privacy notice describing how data is handled across the service.
          </p>
        </section>

        <section className="space-y-3">
          <h2 className="text-xl font-semibold tracking-tight">Information Collected</h2>
          <ul className="list-disc pl-5 space-y-1.5 text-[var(--text-muted)]">
            <li><strong className="text-[var(--text)]">Google OAuth identity:</strong> Email address, display name, profile photo, and unique Google account identifier when you authenticate.</li>
            <li><strong className="text-[var(--text)]">Diagram data:</strong> Saved diagram source code, files, version histories, and sharing configurations.</li>
            <li><strong className="text-[var(--text)]">Account usage &amp; sessions:</strong> Usage records, quota allowances, active sessions, and team memberships where applicable.</li>
            <li><strong className="text-[var(--text)]">Product analytics (only if you allow them):</strong> A small set of PostHog events describing the journey through the app — which page is open, and milestones like opening the editor, signing in, creating, saving, failing to save or exporting a diagram, and setting an agent up. Event values are generic labels only (page names, diagram kinds, file formats, failure reasons, setup steps). Every event carries pseudonymous identifiers only — a random per-browser id and, while signed in, your opaque dg account id — and the choice to allow or decline is itself stored in this browser.</li>
          </ul>
        </section>

        <section className="space-y-3">
          <h2 className="text-xl font-semibold tracking-tight">Purposes of Processing</h2>
          <p>
            Information is used to sign in users, save and render diagrams, provide sharing capabilities, enforce usage quotas, and safeguard the platform against abuse.
          </p>
        </section>

        <section className="space-y-3">
          <h2 className="text-xl font-semibold tracking-tight">Infrastructure &amp; Service Providers</h2>
          <p>
            Google handles authentication, and Cloudflare hosts the application, databases, and object storage. Data processing takes place across provider infrastructure locations without specific geographic residency guarantees.
          </p>
        </section>

        <section className="space-y-3">
          <h2 className="text-xl font-semibold tracking-tight">Product Analytics (Your Choice)</h2>
          <p>
            dg sends product analytics through PostHog <strong className="text-[var(--text)]">only if you answer Allow below or in the on-screen prompt</strong>. Decline means nothing is tracked, exactly as today. Events are minimal and pre-bounded: <code>dg_page_view</code> carries only a generic page name (<code>home</code>, <code>editor</code>, <code>docs</code>…); shared pages, embedded viewers and anything containing a token or an identifier are excluded. <code>dg_diagram_created</code>, <code>dg_diagram_saved</code> and <code>dg_diagram_save_failed</code> carry a diagram kind (for example <code>architecture</code>) or a save-failure reason (<code>auth</code>, <code>conflict</code>, <code>rate_limited</code>…). <code>dg_export_started</code>, <code>…succeeded</code> and <code>…failed</code> carry a file format. <code>dg_sign_in_started</code>, <code>dg_sign_in_succeeded</code>, <code>dg_editor_opened</code> and <code>dg_agent_setup</code> carry no detail at all, or one bounded milestone such as <code>token_created</code>. Every event is tagged only with pseudonymous identifiers: a random id PostHog generates and keeps in this browser to tell this browser from others, and, while you are signed in, your opaque dg account id — so the two can be linked. Your email, name, Google identity and any real-world detail never enter the analytics stream.
          </p>
          <p>
            Never collected: diagram text or titles, file names, raw URLs or query strings, share or access tokens, emails or any information extracted from diagram content, and raw error messages. Keystrokes are never sent; "saved" is recorded only when the server confirmed the write. You can change this choice below at any time; when you decline, the choice only affects this browser, and your account data is unaffected.
          </p>
          <AnalyticsChoice />
        </section>

        <section className="space-y-3">
          <h2 className="text-xl font-semibold tracking-tight">Local Storage &amp; Cookies</h2>
          <p>
            Browser local storage is utilized to persist interface preferences and active editor states, together with your product analytics consent choice. Session cookies help to keep your session authenticated.
          </p>
        </section>

        <section className="space-y-3">
          <h2 className="text-xl font-semibold tracking-tight">Data Transmission &amp; Public Sharing</h2>
          <p>
            Diagram content is transmitted to our cloud backend to facilitate rendering, persistent storage, and exports. When you share via URL or publish a diagram, anyone with the link can view it; avoid including private credentials or confidential secrets in diagram content.
          </p>
        </section>

        <section className="space-y-3">
          <h2 className="text-xl font-semibold tracking-tight">External AI Agents</h2>
          <p>
            dg does not feature a built-in AI model. If you configure or connect third-party AI agents, they read and edit data within the token permissions you grant. Their respective data privacy policies govern their interactions.
          </p>
        </section>

        <section className="space-y-3">
          <h2 className="text-xl font-semibold tracking-tight">Retention &amp; Your Choices</h2>
          <p>
            Data is retained only as long as required to operate your account. You can delete individual diagrams directly from your workspace. For account deletion, data access, or corrections, email{" "}
            <a className="text-[var(--text)] underline hover:text-[var(--text-muted)]" href="mailto:anuj.dev.in@gmail.com">
              anuj.dev.in@gmail.com
            </a>
            . Limited records may be retained to fulfill security and legal obligations. Updates to this policy are published directly on this page.
          </p>
        </section>

        <div className="pt-4 flex gap-4 text-sm">
          <AppLink className="underline text-[var(--text-muted)] hover:text-[var(--text)]" href="/">&larr; Back to Home</AppLink>
          <AppLink className="underline text-[var(--text-muted)] hover:text-[var(--text)]" href="/docs">Documentation</AppLink>
          <AppLink className="underline text-[var(--text-muted)] hover:text-[var(--text)]" href="/support">Support</AppLink>
        </div>
      </div>
    </main>
  );
}

export function SupportPage() {
  usePageMeta(
    "Support - dg",
    "Get help, find troubleshooting steps, and contact support for dg."
  );

  return (
    <main id="main" className="mx-auto w-[min(1520px,calc(100%-48px))] max-[640px]:w-[calc(100%-32px)] py-12 md:py-16 text-[var(--text)]">
      <div className="max-w-[75ch] space-y-10 leading-[1.65]">
        <header className="space-y-3">
          <p className="font-[var(--font-mono)] text-xs uppercase tracking-wider text-[var(--text-muted)]">
            Help &amp; Resources
          </p>
          <h1 className="text-3xl sm:text-4xl font-bold tracking-tight">Support</h1>
          <p className="text-[var(--text-muted)]">
            Need assistance with dg? Check common troubleshooting guidance below or reach out directly via email.
          </p>
        </header>

        <section className="p-6 rounded-[var(--radius-lg)] border border-[var(--border)] bg-[var(--surface)] space-y-4">
          <h2 className="text-xl font-semibold tracking-tight">Contact Support</h2>
          <p className="text-sm text-[var(--text-muted)]">
            Email Anuj for help with your account, diagrams, or a team plan.
          </p>
          <div>
            <a
              className="inline-flex items-center justify-center px-4 py-2 text-sm font-medium rounded-[var(--radius-sm)] bg-[var(--text)] text-[var(--bg)] hover:opacity-90 transition-opacity no-underline"
              href="mailto:anuj.dev.in@gmail.com?subject=dg%20support"
            >
              Email anuj.dev.in@gmail.com
            </a>
          </div>
          <div className="space-y-2 text-sm text-[var(--text-muted)] border-t border-[var(--border)] pt-4">
            <strong className="block text-[var(--text)]">What to include in your message:</strong>
            <ul className="list-disc pl-5 space-y-1">
              <li>Browser and operating system details.</li>
              <li>Exact steps to reproduce the issue.</li>
              <li>Approximate timestamp (with time zone).</li>
              <li>Redacted screenshots showing unexpected behavior.</li>
              <li>Do not include API tokens, passwords, or confidential diagram source text.</li>
            </ul>
          </div>
        </section>

        <section className="space-y-4">
          <h2 className="text-xl font-semibold tracking-tight">Troubleshooting &amp; FAQs</h2>
          <div className="space-y-4">
            <div className="border border-[var(--border)] rounded-[var(--radius-sm)] p-4 bg-[var(--surface)]">
              <h3 className="font-medium mb-1">Sign-in &amp; Authentication</h3>
              <p className="text-sm text-[var(--text-muted)]">
                Check that you are using the intended Google account and that cookies are enabled for dg. Try signing out and signing back in. Include any error message when contacting support.
              </p>
            </div>
            <div className="border border-[var(--border)] rounded-[var(--radius-sm)] p-4 bg-[var(--surface)]">
              <h3 className="font-medium mb-1">Editor Validation Errors</h3>
              <p className="text-sm text-[var(--text-muted)]">
                Inspect syntax errors highlighted in the editor gutter. Test small, sanitized snippets when isolating problematic declarations.
              </p>
            </div>
            <div className="border border-[var(--border)] rounded-[var(--radius-sm)] p-4 bg-[var(--surface)]">
              <h3 className="font-medium mb-1">Exporting</h3>
              <p className="text-sm text-[var(--text-muted)]">
                dg supports SVG and PNG exports. Check the editor for validation errors first, then retry the export. See the documentation for export options and include the selected format if you contact support.
              </p>
            </div>
            <div className="border border-[var(--border)] rounded-[var(--radius-sm)] p-4 bg-[var(--surface)]">
              <h3 className="font-medium mb-1">Quotas &amp; Allowances</h3>
              <p className="text-sm text-[var(--text-muted)]">
                Accounts have a daily allowance of 20 newly saved diagrams and 1,000 saved edits per day, resetting at midnight UTC. Contact us via email for paid team access.
              </p>
            </div>
          </div>
        </section>

        <section className="space-y-4">
          <h2 className="text-xl font-semibold tracking-tight">Quick Links</h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <AppLink href="/docs" className="block p-4 border border-[var(--border)] rounded-[var(--radius-sm)] bg-[var(--surface)] hover:bg-[var(--surface-2)] no-underline text-[var(--text)]">
              <div className="font-medium">Docs</div>
              <div className="text-xs text-[var(--text-muted)] mt-1">Syntax guides and integration docs</div>
            </AppLink>
            <AppLink href="/agents" className="block p-4 border border-[var(--border)] rounded-[var(--radius-sm)] bg-[var(--surface)] hover:bg-[var(--surface-2)] no-underline text-[var(--text)]">
              <div className="font-medium">Agents</div>
              <div className="text-xs text-[var(--text-muted)] mt-1">External AI tools and protocol setup</div>
            </AppLink>
            <AppLink href="/templates" className="block p-4 border border-[var(--border)] rounded-[var(--radius-sm)] bg-[var(--surface)] hover:bg-[var(--surface-2)] no-underline text-[var(--text)]">
              <div className="font-medium">Templates</div>
              <div className="text-xs text-[var(--text-muted)] mt-1">Starter diagrams and architectures</div>
            </AppLink>
          </div>
        </section>

        <div className="pt-4 flex gap-4 text-sm">
          <AppLink className="underline text-[var(--text-muted)] hover:text-[var(--text)]" href="/">&larr; Back to Home</AppLink>
          <AppLink className="underline text-[var(--text-muted)] hover:text-[var(--text)]" href="/privacy">Privacy Notice</AppLink>
        </div>
      </div>
    </main>
  );
}

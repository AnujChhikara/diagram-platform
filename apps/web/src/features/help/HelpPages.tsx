import { usePageMeta } from "../../app/meta.ts";
import { AppLink } from "../../components/AppLink.tsx";

export function PrivacyPage() {
  usePageMeta(
    "Privacy · dg",
    "How dg handles your diagrams locally in your browser and with the optional local stdio MCP server."
  );

  return (
    <main id="main" className="mx-auto w-[min(1200px,calc(100%-48px))] max-[640px]:w-[calc(100%-32px)] py-12 md:py-16 text-[var(--text)]">
      <div className="max-w-[75ch] space-y-10 leading-[1.65]">
        <header className="space-y-3">
          <p className="eyebrow">Privacy</p>
          <h1 className="text-3xl sm:text-4xl font-bold tracking-tight">Local by design</h1>
          <p className="lead text-base sm:text-lg">
            Your diagrams stay in this browser until you choose to export them.
          </p>
        </header>

        <section className="space-y-3">
          <h2 className="text-xl font-semibold tracking-tight">No accounts, backend, or tracking</h2>
          <p className="text-[var(--text-muted)]">
            Editing, validating, previewing, and exporting diagrams happen locally in your browser. dg does not include sign-in, session cookies, remote API endpoints, usage quotas, team accounts, or telemetry scripts.
          </p>
        </section>

        <section className="space-y-3">
          <h2 className="text-xl font-semibold tracking-tight">Browser storage (local per origin)</h2>
          <p className="text-[var(--text-muted)]">
            Your workspace is saved in your browser&apos;s <code className="text-[var(--text)]">localStorage</code> under the key <code className="text-[var(--text)]">dg:workspace</code> (containing your files and active file name), along with local interface preferences such as colour theme and optional scroll sound.
          </p>
          <p className="text-[var(--text-muted)]">
            Because <code className="text-[var(--text)]">localStorage</code> is scoped <strong className="text-[var(--text)]">per origin</strong> (scheme, host, and port), diagrams saved at one local address are not shared with another port, host, browser profile, or device.
          </p>
          <div className="p-6 rounded-[var(--radius-lg)] border border-[var(--border)] bg-[var(--surface)] space-y-2">
            <h3 className="text-base font-semibold tracking-tight text-[var(--text)]">Back up your diagrams</h3>
            <p className="text-sm text-[var(--text-muted)]">
              Clearing browser storage or site data permanently deletes <code className="text-[var(--text)]">dg:workspace</code>. Export or save <code className="text-[var(--text)]">.dg</code> backups before clearing your browser data.
            </p>
          </div>
        </section>

        <section className="space-y-3">
          <h2 className="text-xl font-semibold tracking-tight">Optional local stdio MCP server</h2>
          <p className="text-[var(--text-muted)]">
            dg also includes an optional MCP server (<code className="text-[var(--text)]">apps/mcp/src/main.ts</code>) that runs locally over standard input/output using Node.js. It is <strong className="text-[var(--text)]">separate from the browser editor</strong>: it does not read, sync with, or modify your browser&apos;s <code className="text-[var(--text)]">dg:workspace</code> storage. It only works on diagram text, JSON models, or local <code className="text-[var(--text)]">.dg</code> files passed to its tools.
          </p>
          <p className="text-[var(--text-muted)]">
            dg does not include a built-in AI model. If you connect a third-party AI client to the local MCP server (or paste diagram source or <a className="underline text-[var(--text)] hover:text-[var(--text-muted)]" href="/llms.txt">llms.txt</a> into one), <strong className="text-[var(--text)]">your chosen AI client may send diagram content, rendered previews, or tool outputs to its AI provider</strong> under that provider&apos;s own privacy policy. Review your client&apos;s settings before working with sensitive diagrams.
          </p>
        </section>

        <section className="space-y-3">
          <h2 className="text-xl font-semibold tracking-tight">Exported files and embedded source</h2>
          <p className="text-[var(--text-muted)]">
            SVG and PNG exports can embed your diagram&apos;s <code className="text-[var(--text)]">.dg</code> source text in metadata, so anyone with the file may be able to read it. Browser PDF downloads contain the drawing only. Avoid placing passwords, API keys, or other secrets inside diagram source text that you share.
          </p>
        </section>

        <nav className="pt-4 border-t border-[var(--border)] flex flex-wrap gap-4 text-sm" aria-label="Related pages">
          <AppLink className="underline text-[var(--text-muted)] hover:text-[var(--text)]" href="/">Home</AppLink>
          <AppLink className="underline text-[var(--text-muted)] hover:text-[var(--text)]" href="/editor">Editor</AppLink>
          <AppLink className="underline text-[var(--text-muted)] hover:text-[var(--text)]" href="/docs">Docs</AppLink>
          <AppLink className="underline text-[var(--text-muted)] hover:text-[var(--text)]" href="/agents">Agents (local MCP)</AppLink>
          <AppLink className="underline text-[var(--text-muted)] hover:text-[var(--text)]" href="/templates">Templates</AppLink>
        </nav>
      </div>
    </main>
  );
}

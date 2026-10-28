import { renderedScheme } from "../../shared/theme.ts";
import { PageSkeleton } from "../../components/Loading.tsx";
import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { KINDS } from "@dg/model/kinds";
import { copyShared, sharedDiagram, type SharedDiagram } from "../../shared/cloud.ts";
import { highlightToHtml } from "../../shared/dg-language.ts";
import { exactTime, timeAgo } from "../../shared/time.ts";
import { toast } from "../../shared/ui.ts";
import { trackDiagramCreated } from "../../shared/journey.ts";
import { AppLink } from "../../components/AppLink.tsx";
import { usePageMeta } from "../../app/meta.ts";
import { ANONYMOUS, keys } from "../../app/keys.ts";
import { useSessionState } from "../../app/session.ts";
import { ShareViewer, type ViewerTheme } from "./ShareViewer.tsx";

function kindName(kind: string): string {
  return (KINDS as Record<string, { name: string } | undefined>)[kind]?.name ?? kind;
}

function escapeAttribute(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

function fileName(name: string, extension: string): string {
  return name.replace(/\.dg$/, extension);
}

function viewerKey(session: ReturnType<typeof useSessionState>): string {
  if (session.status === "signed-in") return session.user.id;
  if (session.status === "pending" || session.status === "error") return `session:${session.status}`;
  return ANONYMOUS;
}

function svgUrl(token: string, theme: ViewerTheme, snapshot?: string | null): string {
  const url = new URL(`/s/${token}.svg`, location.origin);
  if (theme === "light" || theme === "dark") url.searchParams.set("theme", theme);
  if (snapshot) url.searchParams.set("snapshot", snapshot);
  return url.toString();
}

function pngUrl(token: string, sourceless: boolean, snapshot?: string | null, theme?: ViewerTheme): string {
  const url = new URL(`/s/${token}.png`, location.origin);
  if (sourceless) url.searchParams.set("source", "0");
  if (snapshot) url.searchParams.set("snapshot", snapshot);
  if (theme === "light" || theme === "dark") url.searchParams.set("theme", theme);
  return url.toString();
}

export function SharePage() {
  const { token = "" } = useParams();
  const session = useSessionState();
  const viewer = viewerKey(session);
  const [params] = useSearchParams();
  return <SharedView key={`${token}:${viewer}:${params.get("snapshot") ?? "latest"}`} />;
}

function SharedView() {
  usePageMeta("Shared diagram · dg");
  const copyStarted = useRef(false);
  const { token = "" } = useParams();
  const [params, setParams] = useSearchParams();
  const snapshot = params.get("snapshot");
  const [previewTheme, setPreviewTheme] = useState<ViewerTheme>("auto");
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const session = useSessionState();
  const viewer = viewerKey(session);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const shared = useQuery({
    queryKey: snapshot ? [...keys.shared(token, viewer), snapshot] : keys.shared(token, viewer),
    queryFn: ({ signal }) => snapshot ? sharedDiagram(token, signal, snapshot) : sharedDiagram(token, signal),
    enabled: token !== "",
    staleTime: 60_000,
    retry: false,
  });

  const copy = useMutation<{ name: string }, unknown, string>({
    mutationFn: () => snapshot ? copyShared(token, snapshot) : copyShared(token),
    onSuccess: ({ name }, kind) => {
      // The kind is bound to the mutation, resolved when the copy started —
      // the `shared` query cache may have refreshed (or gone stale) by the
      // time the copy resolves, so it must not be read here.
      trackDiagramCreated(kind);
      if (session.status === "signed-in") void queryClient.invalidateQueries({ queryKey: keys.private.forUser(session.user.id) });
      if (mounted.current) navigate(`/editor?space=&file=${encodeURIComponent(name)}`);
    },
    onError: (error: unknown) => {
      if (!mounted.current) return;
      const status = (error as { status?: number }).status;
      if (status === 401) {
        window.location.href = `/auth/google?return=${encodeURIComponent(`/s/${token}?copy=1${snapshot ? `&snapshot=${encodeURIComponent(snapshot)}` : ""}`)}`;
        return;
      }
      toast(error instanceof Error ? error.message : "Could not make a copy", "error");
    },
  });

  const info: SharedDiagram | undefined = shared.data;

  // The server writes the title for a shared page; keep it in step.
  useEffect(() => {
    if (!info) return;
    document.title = `${info.title ?? info.name} · dg`;
  }, [info]);

  // A link that came back from signing in asks for a copy straight away.
  useEffect(() => {
    if (!params.has("copy") || copyStarted.current) return;
    if (shared.status !== "success" || shared.data?.owned) return;
    if (session.status === "pending" || session.status === "error") return;
    if (session.status !== "signed-in") {
      window.location.href = `/auth/google?return=${encodeURIComponent(`/s/${token}?copy=1${snapshot ? `&snapshot=${encodeURIComponent(snapshot)}` : ""}`)}`;
      return;
    }
    copyStarted.current = true;
    const next = new URLSearchParams(params);
    next.delete("copy");
    setParams(next, { replace: true });
    copy.mutate(shared.data!.kind);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shared.status, session.status, params, setParams, token]);

  const copyText = async (text: string, done: string): Promise<void> => {
    try {
      await navigator.clipboard.writeText(text);
      toast(done);
    } catch {
      toast("Could not copy; select the text instead", "error");
    }
  };

  const fetchSvg = useCallback(async (theme: ViewerTheme, signal?: AbortSignal): Promise<string | undefined> => {
    const response = await fetch(svgUrl(token, theme, snapshot), { credentials: "same-origin", ...(signal ? { signal } : {}) });
    if (!response.ok) {
      const error = new Error(response.status === 404 ? "This link no longer works." : "Could not load the diagram.");
      (error as { status?: number }).status = response.status;
      throw error;
    }
    return response.text();
  }, [token, snapshot]);

  if (shared.status === "error") {
    return (
      <main id="main" className="w-[min(1200px,calc(100%-48px))] mx-auto py-[40px_88px] share">
        <div className="share-missing grid justify-items-center gap-3 py-24 px-6 text-center">
          <h1 className="text-[26px]">This link doesn't work</h1>
          <p className="text-[color:var(--text-muted)]">It may have been turned off by its owner, or the address is incomplete.</p>
          <AppLink className="btn btn-primary" href="/">
            Go to dg
          </AppLink>
        </div>
      </main>
    );
  }

  if (!info) {
    return (
      <PageSkeleton kind="share" label="Loading the diagram…" />
    );
  }

  const heading = info.title ?? info.name;
  const sourcelessPng = pngUrl(token, true, snapshot, previewTheme === "auto" ? renderedScheme() : previewTheme);
  return (
    <main id="main" className="w-[min(1200px,calc(100%-48px))] mx-auto py-[40px_88px] share">
      <div className="share-head flex items-end justify-between gap-6 flex-wrap mb-6">
        <div className="share-heading grid gap-2 min-w-0">
          <p className="share-kicker flex items-center gap-2 text-[color:var(--text-faint)] text-[13px]">
            <span className="pill share-kind bg-[var(--surface-2)] text-[color:var(--text-muted)]">{kindName(info.kind)}</span> Shared with you {snapshot ? "· Frozen capture" : ""}
          </p>
          <h1 className="share-title text-[clamp(26px,3.6vw,38px)] tracking-[-0.035em] [overflow-wrap:anywhere]">{heading}</h1>
          <p className="share-meta text-[color:var(--text-muted)] text-[14px]" title={exactTime(info.updatedAt)}>
            {info.name} · updated {timeAgo(info.updatedAt)}
          </p>
        </div>
        <div className="share-actions flex flex-wrap gap-2">
          {session.status === "signed-in" && info.owned ? (
            <AppLink className="btn btn-primary share-open" href={`/editor?space=${encodeURIComponent(info.space ?? "")}&file=${encodeURIComponent(info.currentName ?? info.name)}`}>
              {snapshot ? "Open latest in editor" : "Open in editor"}
            </AppLink>
          ) : (
            <button className="btn btn-primary share-copy" type="button" disabled={copy.isPending || copy.isSuccess || session.status === "pending" || session.status === "error"} onClick={() => copy.mutate(info.kind)}>
              <span className="share-copy-label">{copy.isPending ? "Copying…" : copy.isSuccess ? "Copied" : "Make a copy"}</span>
            </button>
          )}
          <a className="btn share-svg" download={fileName(info.name, ".svg")} href={svgUrl(token, previewTheme === "auto" ? renderedScheme() : previewTheme, snapshot)}>
            SVG
          </a>
          <a className="btn share-png" download={fileName(info.name, ".png")} href={sourcelessPng}>
            PNG
          </a>
          {"v1" in session && session.v1 ? <button className="btn btn-ghost" type="button" onClick={() => void copyText(`<iframe src="${location.origin}/embed/${token}${snapshot ? `?snapshot=${snapshot}` : ""}" title="${escapeAttribute(heading)}" width="100%" height="480" loading="lazy" allowfullscreen referrerpolicy="no-referrer" style="border:0"></iframe>`, "Embed code copied")}>Copy embed</button> : null}
          <button className="btn btn-ghost share-link" type="button" onClick={() => void copyText(`${location.origin}/s/${token}${snapshot ? `?snapshot=${snapshot}` : ""}`, "Link copied")}>
            Copy link
          </button>
        </div>
      </div>
      <ShareViewer
        key={snapshot ?? "latest"}
        initialTheme={info.theme ?? "auto"}
        themeLocked={Boolean(snapshot)}
        onThemeChange={setPreviewTheme}
        fetchSvg={fetchSvg}
        fallbackUrl={sourcelessPng}
        title={heading}
        kindName={kindName(info.kind)}
      />
      <p className="share-meta text-[color:var(--text-muted)] text-[14px]">Public link: anyone with this link or embed can view and copy the diagram source and its dependencies.</p>
      <details className="share-source mt-5 border border-[var(--border)] rounded-[var(--radius)] bg-[var(--surface)]">
        <summary className="px-4 py-3 font-[560] text-[14px] cursor-pointer">View source</summary>
        <div className="share-source-body relative px-4 pb-4">
          <button className="btn btn-ghost share-copy-source absolute top-2 right-6 h-[30px] text-[13px]" type="button" onClick={() => void copyText(info.source, "Source copied")}>
            Copy source
          </button>
          <pre className="code-block max-h-[420px]">
            <code dangerouslySetInnerHTML={{ __html: highlightToHtml(info.source) }} />
          </pre>
        </div>
      </details>
      <section className="share-cta flex items-center justify-between gap-4 flex-wrap mt-8 p-[18px_20px] border border-[var(--border)] rounded-[var(--radius)] bg-[var(--surface-2)] text-[color:var(--text-muted)]">
        <p>
          <strong className="text-[var(--text)]">Made with dg.</strong> Diagrams you write as text, sharp in Google Docs and readable by AI agents.
        </p>
        <AppLink className="text-link" href="/">
          See how it works
        </AppLink>
      </section>
    </main>
  );
}

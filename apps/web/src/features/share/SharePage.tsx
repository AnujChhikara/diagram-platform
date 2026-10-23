import { useEffect, useRef } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { KINDS } from "@dg/model/kinds";
import { copyShared, sharedDiagram, type SharedDiagram } from "../../shared/cloud.ts";
import { highlightToHtml } from "../../shared/dg-language.ts";
import { exactTime, timeAgo } from "../../shared/time.ts";
import { toast } from "../../shared/ui.ts";
import { AppLink } from "../../components/AppLink.tsx";
import { usePageMeta } from "../../app/meta.ts";
import { ANONYMOUS, keys } from "../../app/keys.ts";
import { useSessionState } from "../../app/session.ts";

function kindName(kind: string): string {
  return (KINDS as Record<string, { name: string } | undefined>)[kind]?.name ?? kind;
}

function fileName(name: string, extension: string): string {
  return name.replace(/\.dg$/, extension);
}

function viewerKey(session: ReturnType<typeof useSessionState>): string {
  if (session.status === "signed-in") return session.user.id;
  if (session.status === "pending" || session.status === "error") return `session:${session.status}`;
  return ANONYMOUS;
}

export function SharePage() {
  const { token = "" } = useParams();
  const session = useSessionState();
  const viewer = viewerKey(session);
  return <SharedView key={`${token}:${viewer}`} />;
}

function SharedView() {
  usePageMeta("Shared diagram · dg");
  const copyStarted = useRef(false);
  const { token = "" } = useParams();
  const [params, setParams] = useSearchParams();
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
    queryKey: keys.shared(token, viewer),
    queryFn: ({ signal }) => sharedDiagram(token, signal),
    enabled: token !== "",
    staleTime: 60_000,
    retry: false,
  });

  const copy = useMutation({
    mutationFn: () => copyShared(token),
    onSuccess: ({ name }) => {
      if (session.status === "signed-in") void queryClient.invalidateQueries({ queryKey: keys.private.forUser(session.user.id) });
      if (mounted.current) navigate(`/editor?space=&file=${encodeURIComponent(name)}`);
    },
    onError: (error: unknown) => {
      if (!mounted.current) return;
      const status = (error as { status?: number }).status;
      if (status === 401) {
        window.location.href = `/auth/google?return=${encodeURIComponent(`/s/${token}?copy=1`)}`;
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
      window.location.href = `/auth/google?return=${encodeURIComponent(`/s/${token}?copy=1`)}`;
      return;
    }
    copyStarted.current = true;
    const next = new URLSearchParams(params);
    next.delete("copy");
    setParams(next, { replace: true });
    copy.mutate();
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

  if (shared.status === "error") {
    return (
      <main id="main" className="container share">
        <div className="share-missing">
          <h1>This link doesn't work</h1>
          <p>It may have been turned off by its owner, or the address is incomplete.</p>
          <AppLink className="btn btn-primary" href="/">
            Go to dg
          </AppLink>
        </div>
      </main>
    );
  }

  if (!info) {
    return (
      <main id="main" className="container share" aria-busy="true">
        <p className="share-loading">Loading the diagram…</p>
      </main>
    );
  }

  const heading = info.title ?? info.name;
  return (
    <main id="main" className="container share">
      <div className="share-head">
        <div className="share-heading">
          <p className="share-kicker">
            <span className="pill share-kind">{kindName(info.kind)}</span> Shared with you
          </p>
          <h1 className="share-title">{heading}</h1>
          <p className="share-meta" title={exactTime(info.updatedAt)}>
            {info.name} · updated {timeAgo(info.updatedAt)}
          </p>
        </div>
        <div className="share-actions">
          {session.status === "signed-in" && info.owned ? (
            <AppLink className="btn btn-primary share-open" href={`/editor?space=${encodeURIComponent(info.space ?? "")}&file=${encodeURIComponent(info.name)}`}>
              Open in editor
            </AppLink>
          ) : (
            <button className="btn btn-primary share-copy" type="button" disabled={copy.isPending || copy.isSuccess || session.status === "pending" || session.status === "error"} onClick={() => copy.mutate()}>
              <span className="share-copy-label">{copy.isPending ? "Copying…" : copy.isSuccess ? "Copied" : "Make a copy"}</span>
            </button>
          )}
          <a className="btn share-svg" download={fileName(info.name, ".svg")} href={info.image}>
            SVG
          </a>
          <a className="btn share-png" download={fileName(info.name, ".png")} href={info.png}>
            PNG
          </a>
          <button className="btn btn-ghost share-link" type="button" onClick={() => void copyText(`${location.origin}/s/${token}`, "Link copied")}>
            Copy link
          </button>
        </div>
      </div>
      <figure className="share-canvas">
        <img className="share-image" src={info.image} alt={`${kindName(info.kind)}: ${heading}`} />
      </figure>
      <details className="share-source">
        <summary>View source</summary>
        <div className="share-source-body">
          <button className="btn btn-ghost share-copy-source" type="button" onClick={() => void copyText(info.source, "Source copied")}>
            Copy source
          </button>
          <pre className="code-block">
            <code dangerouslySetInnerHTML={{ __html: highlightToHtml(info.source) }} />
          </pre>
        </div>
      </details>
      <section className="share-cta">
        <p>
          <strong>Made with dg.</strong> Diagrams you write as text, sharp in Google Docs and readable by AI agents.
        </p>
        <AppLink className="text-link" href="/">
          See how it works
        </AppLink>
      </section>
    </main>
  );
}

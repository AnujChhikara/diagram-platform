import { renderedScheme } from "../../shared/theme.ts";
import { PageSkeleton } from "../../components/Loading.tsx";
import { useCallback, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useMutation, useQuery } from "@tanstack/react-query";
import { KINDS } from "@dg/model/kinds";
import { captureRemote, CloudError } from "../../shared/cloud.ts";
import { usePageMeta } from "../../app/meta.ts";
import { keys } from "../../app/keys.ts";
import { AuthGate } from "../../components/AuthGate.tsx";
import { ShareViewer, type ViewerTheme } from "./ShareViewer.tsx";
import type { Account } from "../../shared/cloud.ts";

function kindName(kind: string): string {
  return (KINDS as Record<string, { name: string } | undefined>)[kind]?.name ?? kind;
}

type PrivateViewerInfo = {
  id: string;
  name: string;
  title: string | null;
  kind: string;
  updatedAt: number;
  svgUrl: string;
  pngUrl: string;
  theme?: ViewerTheme;
  role: "owner" | "editor" | "viewer";
};

async function fetchViewerInfo(id: string, snapshot: string | null, signal?: AbortSignal): Promise<PrivateViewerInfo> {
  const response = await fetch(`/api/diagrams/${id}/viewer${snapshot ? `?snapshot=${encodeURIComponent(snapshot)}` : ""}`, { credentials: "same-origin", signal });
  if (!response.ok) {
    throw new CloudError(response.status, response.status === 404 ? "Diagram not found" : "Could not load the diagram");
  }
  return response.json() as Promise<PrivateViewerInfo>;
}

function PrivateView({ id, user }: { id: string; user: Account }) {
  usePageMeta("Private diagram · dg");
  const [params] = useSearchParams();
  const snapshot = params.get("snapshot");
  const navigate = useNavigate();
  const [previewTheme, setPreviewTheme] = useState<ViewerTheme>("auto");
  const capture = useMutation({ mutationFn: () => captureRemote(id, previewTheme === "auto" ? renderedScheme() : previewTheme), onSuccess: (result) => navigate(result.viewer) });
  const info = useQuery({
    queryKey: [...keys.private.diagram(user.id, id), "viewer", snapshot],
    queryFn: ({ signal }) => fetchViewerInfo(id, snapshot, signal),
    retry: false,
  });

  const fetchSvg = useCallback(async (theme: ViewerTheme, signal?: AbortSignal): Promise<string> => {
    const url = new URL(`/api/diagrams/${encodeURIComponent(id)}/viewer.svg`, location.origin);
    url.searchParams.set("theme", theme);
    if (snapshot) url.searchParams.set("snapshot", snapshot);
    const response = await fetch(url, { credentials: "same-origin", ...(signal ? { signal } : {}) });
    if (!response.ok) throw new CloudError(response.status, "Could not load the diagram.");
    return response.text();
  }, [id, snapshot]);

  if (info.status === "pending") return <PageSkeleton kind="share" label="Loading the diagram…" />;
  if (info.status === "error") {
    const status = (info.error as { status?: number }).status;
    return (
      <main id="main" className="w-[min(1200px,calc(100%-48px))] mx-auto py-[40px_88px] share">
        <div className="share-missing grid justify-items-center gap-3 py-24 px-6 text-center">
          <h1 className="text-[26px]">{status === 404 ? "Diagram not found" : "Could not load the diagram"}</h1>
          <p className="text-[color:var(--text-muted)]">{status === 403 ? "You don't have permission to view this diagram." : "The link may be old or you may need to sign in again."}</p>
        </div>
      </main>
    );
  }

  const data = info.data;
  const heading = data.title ?? data.name;
  const fallbackUrl = new URL(data.pngUrl, location.origin);
  fallbackUrl.searchParams.set("theme", previewTheme === "auto" ? renderedScheme() : previewTheme);

  return (
    <main id="main" className="w-[min(1200px,calc(100%-48px))] mx-auto py-[40px_88px] share">
      <div className="share-head flex items-end justify-between gap-6 flex-wrap mb-6">
        <div className="share-heading grid gap-2 min-w-0">
          <p className="share-kicker flex items-center gap-2 text-[color:var(--text-faint)] text-[13px]">
            <span className="pill share-kind bg-[var(--surface-2)] text-[color:var(--text-muted)]">{kindName(data.kind)}</span> Private diagram {snapshot ? "· Frozen capture" : ""}
          </p>
          <h1 className="share-title text-[clamp(26px,3.6vw,38px)] tracking-[-0.035em] [overflow-wrap:anywhere]">{heading}</h1>
          <p className="share-meta text-[color:var(--text-muted)] text-[14px]">{data.name}</p>
        </div>
      </div>
      {info.data.role !== "viewer" && !snapshot && <div className="share-actions flex flex-wrap gap-2"><button className="btn" disabled={capture.isPending} onClick={() => capture.mutate()}>{capture.isPending ? "Capturing…" : "Create frozen link"}</button></div>}
      {capture.isError && <p role="alert">{capture.error.message}</p>}
      {snapshot && <p>This link keeps the captured source, dependencies and image. Access still follows the diagram's workspace permissions.</p>}
      <ShareViewer onThemeChange={setPreviewTheme} fetchSvg={fetchSvg} fallbackUrl={fallbackUrl.toString()} title={heading} kindName={kindName(data.kind)} initialTheme={data.theme ?? "auto"} themeLocked={Boolean(snapshot)} />
    </main>
  );
}

export function PrivateViewPage() {
  const { id = "" } = useParams();
  return (
    <AuthGate>
      {(user: Account) => <PrivateView id={id} user={user} key={`${id}:${user.id}`} />}
    </AuthGate>
  );
}

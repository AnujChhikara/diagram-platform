import { useCallback } from "react";
import { useParams } from "react-router-dom";
import { CloudError } from "../../shared/cloud.ts";
import { ShareViewer, type ViewerTheme } from "./ShareViewer.tsx";

export function ManagedDeliveryViewer() {
  const { token = "" } = useParams();

  const fetchSvg = useCallback(async (_theme: ViewerTheme, signal?: AbortSignal): Promise<string> => {
    const response = await fetch(`/p/${encodeURIComponent(token)}.svg`, {
      credentials: "omit",
      cache: "no-store",
      ...(signal ? { signal } : {}),
    });
    if (!response.ok) throw new CloudError(response.status, "This managed diagram is unavailable.");
    return response.text();
  }, [token]);

  return (
    <main className="managed-delivery-viewer embed-page w-full max-w-none h-dvh p-0 m-0 flex flex-col">
      <ShareViewer
        fetchSvg={fetchSvg}
        fallbackUrl={`/p/${encodeURIComponent(token)}.svg`}
        title="Diagram"
        kindName="Diagram"
        initialTheme="light"
        themeLocked
      />
    </main>
  );
}
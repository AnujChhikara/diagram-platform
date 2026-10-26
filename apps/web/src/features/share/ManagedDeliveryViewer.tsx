import { useCallback } from "react";
import { useParams } from "react-router-dom";
import { CloudError } from "../../shared/cloud.ts";
import { ShareViewer, type ViewerTheme } from "./ShareViewer.tsx";

export function ManagedDeliveryViewer() {
  const { token, id } = useParams();
  const privateView = !token && Boolean(id);
  const resource = privateView ? id! : token!;

  const fetchSvg = useCallback(async (_theme: ViewerTheme, signal?: AbortSignal): Promise<string> => {
    const path = privateView
      ? `/api/v1/deliveries/${encodeURIComponent(resource)}/viewer.svg`
      : `/p/${encodeURIComponent(resource)}.svg`;
    const response = await fetch(path, {
      credentials: privateView ? "same-origin" : "omit",
      cache: "no-store",
      ...(signal ? { signal } : {}),
    });
    if (!response.ok) throw new CloudError(response.status, "This managed diagram is unavailable.");
    return response.text();
  }, [privateView, resource]);

  const fallbackUrl = privateView
    ? `/api/v1/deliveries/${encodeURIComponent(resource)}/viewer.svg`
    : `/p/${encodeURIComponent(resource)}.svg`;

  return (
    <main className="managed-delivery-viewer embed-page w-full max-w-none h-dvh p-0 m-0 flex flex-col">
      <ShareViewer
        fetchSvg={fetchSvg}
        fallbackUrl={fallbackUrl}
        title="Diagram"
        kindName="Diagram"
        initialTheme="light"
        themeLocked
      />
    </main>
  );
}
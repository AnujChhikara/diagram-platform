import { useCallback, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ShareViewer, type ViewerTheme } from './ShareViewer.tsx';
import { CloudError, type SharedDiagram } from '../../shared/cloud.ts';

/** Public, read-only iframe surface. No account controls, copy action or private-token URL. */
export function EmbedPage() {
 const { token = '' } = useParams();
 const [params] = useSearchParams();
 const snapshot = params.get('snapshot');
 const [previewTheme, setPreviewTheme] = useState<ViewerTheme>('light');
 const suffix = snapshot ? `?snapshot=${encodeURIComponent(snapshot)}` : '';
 const info = useQuery({
   queryKey: ['public', 'embed', token, snapshot],
   queryFn: async ({ signal }): Promise<SharedDiagram> => {
     const response = await fetch(`/api/shared/${encodeURIComponent(token)}${suffix}`, { signal, credentials: 'omit' });
     if (!response.ok) throw new CloudError(response.status, 'This shared diagram is unavailable.');
     return response.json();
   }, retry: false,
 });
 const fetchSvg = useCallback(async (theme: ViewerTheme, signal?: AbortSignal) => {
   const query = new URLSearchParams({ theme });
   if (snapshot) query.set('snapshot', snapshot);
   const response = await fetch(`/s/${encodeURIComponent(token)}.svg?${query}`, { credentials: 'omit', ...(signal ? { signal } : {}) });
   if (!response.ok) throw new CloudError(response.status, 'The owner may have stopped sharing this diagram.');
   return response.text();
 }, [token, snapshot]);
 if (info.status === 'pending') return <main id="main" className="embed-page w-full max-w-none h-dvh p-0 m-0 flex flex-col"><p role="status">Loading diagram…</p></main>;
 if (info.status === 'error') return <main id="main" className="embed-page w-full max-w-none h-dvh p-0 m-0 flex flex-col"><p role="alert">This shared diagram is unavailable.</p><button className="btn" onClick={() => void info.refetch()}>Retry</button></main>;
 const title = info.data.title ?? info.data.name;
 return <main id="main" className="embed-page w-full max-w-none h-dvh p-0 m-0 flex flex-col"><ShareViewer onThemeChange={setPreviewTheme} fetchSvg={fetchSvg} fallbackUrl={`/s/${token}.png?theme=${previewTheme}${snapshot ? `&snapshot=${snapshot}` : ""}`} title={title} kindName={info.data.kind} initialTheme={info.data.theme ?? 'auto'} themeLocked={Boolean(snapshot)} /><a className="embed-attribution block px-3 py-1.5 text-[12px] text-[color:var(--text-muted)] text-right" href={`/s/${token}${suffix}`} target="_blank" rel="noopener noreferrer">Open {title} in dg ↗</a></main>;
}

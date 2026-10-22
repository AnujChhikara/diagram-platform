import { useEffect } from "react";

const DEFAULT_TITLE = "dg: diagrams you write as text";
const DEFAULT_DESCRIPTION = "Write sequence, flow and architecture diagrams as a few lines of text. Paste them sharp into Google Docs, commit them to GitHub and GitLab, and let AI agents write and correct them.";

function setMeta(name: string, content: string): void {
  let element = document.querySelector<HTMLMetaElement>(`meta[name="${name}"]`);
  if (!element) {
    element = document.createElement("meta");
    element.name = name;
    document.head.append(element);
  }
  element.content = content;
}

/** Keep the document title and description in step with the route. */
export function usePageMeta(title: string, description = DEFAULT_DESCRIPTION): void {
  useEffect(() => {
    document.title = title;
    setMeta("description", description);
  }, [title, description]);
}

export function useDefaultTitle(): void {
  useEffect(() => {
    document.title = DEFAULT_TITLE;
    setMeta("description", DEFAULT_DESCRIPTION);
  }, []);
}

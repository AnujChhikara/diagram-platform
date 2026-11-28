import type { ReactElement, SVGProps } from "react";
import { AppLink } from "../../components/AppLink.tsx";

type IconProps = SVGProps<SVGSVGElement>;

function DocsIcon(props: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>
      <path d="M6 3h8l4 4v14H6z" />
      <path d="M14 3v4h4" />
      <path d="M9 12h6M9 16h4" />
    </svg>
  );
}

function GitIcon(props: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>
      <circle cx="7" cy="5" r="2.2" />
      <circle cx="7" cy="19" r="2.2" />
      <circle cx="17" cy="9" r="2.2" />
      <path d="M7 7.2v9.6" />
      <path d="M17 11.2c0 3.2-2.4 4.4-5 4.8" />
    </svg>
  );
}

function SlidesIcon(props: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>
      <rect x="3" y="4" width="18" height="12" rx="2" />
      <path d="M12 16v4M8 20h8" />
    </svg>
  );
}

function MermaidIcon(props: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>
      <path d="M9 7 5 12l4 5" />
      <path d="m15 7 4 5-4 5" />
      <path d="m13 5-2 14" />
    </svg>
  );
}

function PrintIcon(props: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>
      <path d="M7 9V3h10v6" />
      <rect x="4" y="9" width="16" height="7" rx="2" />
      <path d="M7 14h10v7H7z" />
    </svg>
  );
}

type Card = {
  id: string;
  title: string;
  detail: string;
  action: string;
  href: string;
  Icon: (props: IconProps) => ReactElement;
};

const CARDS: Card[] = [
  {
    id: "docs",
    title: "Google Docs",
    detail: "A PNG at 1,872 px wide, three times the page width, so it stays sharp at 100% zoom.",
    action: "Copy for Docs, then paste",
    href: "/editor",
    Icon: DocsIcon,
  },
  {
    id: "git",
    title: "GitHub and GitLab",
    detail: "An SVG that follows the reader's light or dark theme, with the fonts inside it.",
    action: "Download the SVG and commit it",
    href: "/docs#export",
    Icon: GitIcon,
  },
  {
    id: "slides",
    title: "Slides, Notion, Slack",
    detail: "A PNG at 2×, in the light or the dark theme, for anywhere a picture goes.",
    action: "Download the PNG",
    href: "/editor",
    Icon: SlidesIcon,
  },
  {
    id: "mermaid",
    title: "Mermaid",
    detail: "A Mermaid block that GitHub, GitLab and Notion render, with notes on anything it can't show.",
    action: "Copy as Mermaid",
    href: "/docs#mermaid",
    Icon: MermaidIcon,
  },
  {
    id: "print",
    title: "Print and email",
    detail: "A JPEG for the tools that refuse a PNG, or a vector PDF with the fonts embedded from the dg command line.",
    action: "Export for print",
    href: "/docs#cli",
    Icon: PrintIcon,
  },
];

export function DestinationCards() {
  return (
    <div className="destinations">
      {CARDS.map((card) => (
        <article className="destination-card" key={card.id}>
          <span className="destination-icon">
            <card.Icon />
          </span>
          <h3 className="destination-title">{card.title}</h3>
          <p className="destination-detail">{card.detail}</p>
          <AppLink className="destination-action" href={card.href}>
            {card.action}
            <span aria-hidden="true"> →</span>
          </AppLink>
        </article>
      ))}
    </div>
  );
}

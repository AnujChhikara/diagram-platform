import type { SVGProps } from "react";

export function ReusableModelsArt(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 320 180" aria-hidden="true" {...props}>
      <defs>
        <linearGradient id="mk-art-1" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#e8f0ec" />
          <stop offset="100%" stopColor="#cfe0d8" />
        </linearGradient>
        <linearGradient id="mk-art-1b" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#24483f" />
          <stop offset="100%" stopColor="#2f7a5f" />
        </linearGradient>
      </defs>
      <rect width="320" height="180" rx="16" fill="url(#mk-art-1)" />
      <g stroke="url(#mk-art-1b)" strokeWidth="2" fill="none" opacity="0.85">
        <path d="M60 52 C 120 52, 120 90, 180 90" />
        <path d="M60 128 C 120 128, 120 90, 180 90" />
        <path d="M180 90 C 220 90, 220 60, 260 60" />
        <path d="M180 90 C 220 90, 220 120, 260 120" />
      </g>
      <g>
        <rect x="36" y="40" width="48" height="24" rx="6" fill="#ffffff" stroke="#c7d3cc" />
        <rect x="36" y="116" width="48" height="24" rx="6" fill="#ffffff" stroke="#c7d3cc" />
        <rect x="156" y="78" width="48" height="24" rx="6" fill="#24483f" />
        <rect x="236" y="48" width="48" height="24" rx="6" fill="#ffffff" stroke="#c7d3cc" />
        <rect x="236" y="108" width="48" height="24" rx="6" fill="#ffffff" stroke="#c7d3cc" />
      </g>
      <g fill="#24483f" fontSize="10" fontFamily="Inter, system-ui" fontWeight="600">
        <text x="60" y="56" textAnchor="middle">model</text>
        <text x="60" y="132" textAnchor="middle">model</text>
      </g>
      <g fill="#ffffff" fontSize="10" fontFamily="Inter, system-ui" fontWeight="600">
        <text x="180" y="94" textAnchor="middle">shared</text>
      </g>
    </svg>
  );
}

export function AiWorkflowsArt(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 320 180" aria-hidden="true" {...props}>
      <defs>
        <linearGradient id="mk-art-2" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#f1f4f1" />
          <stop offset="100%" stopColor="#e3ebe6" />
        </linearGradient>
        <linearGradient id="mk-art-2b" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#8fd1bf" />
          <stop offset="100%" stopColor="#24483f" />
        </linearGradient>
      </defs>
      <rect width="320" height="180" rx="16" fill="url(#mk-art-2)" />
      <rect x="24" y="28" width="150" height="74" rx="12" fill="#ffffff" stroke="#c7d3cc" />
      <path d="M60 102 L 48 118 L 76 102 Z" fill="#ffffff" stroke="#c7d3cc" />
      <g fill="#52645d" fontSize="10" fontFamily="Inter, system-ui">
        <text x="40" y="48">"add a cache"</text>
        <text x="40" y="66">"between api"</text>
        <text x="40" y="84">"and db"</text>
      </g>
      <g transform="translate(196,32)">
        <rect x="0" y="0" width="100" height="116" rx="10" fill="#ffffff" stroke="#c7d3cc" />
        {["parse", "validate", "render", "export"].map((s, i) => (
          <g key={s} transform={`translate(10,${12 + i * 26})`}>
            <circle cx="8" cy="8" r="7" fill="url(#mk-art-2b)" />
            <path d="M4.5 8 L 7 10.5 L 11.5 5.5" fill="none" stroke="#ffffff" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
            <text x="22" y="12" fill="#17231f" fontSize="10" fontFamily="Inter, system-ui" fontWeight="500">{s}</text>
          </g>
        ))}
      </g>
    </svg>
  );
}

export function CrispExportsArt(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 320 180" aria-hidden="true" {...props}>
      <defs>
        <linearGradient id="mk-art-3" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="100%" stopColor="#f1f4f1" />
        </linearGradient>
      </defs>
      <rect width="320" height="180" rx="16" fill="url(#mk-art-3)" stroke="#dde5e0" />
      <rect x="40" y="24" width="120" height="132" rx="8" fill="#ffffff" stroke="#c7d3cc" />
      <g stroke="#24483f" strokeWidth="1.2" opacity="0.9">
        <rect x="52" y="36" width="96" height="56" rx="4" fill="#e8f0ec" />
      </g>
      <g fill="#52645d" fontSize="9" fontFamily="Inter, system-ui">
        <text x="52" y="108">Title</text>
        <text x="52" y="124">body text...</text>
      </g>
      <g transform="translate(196,40)">
        <circle cx="46" cy="46" r="40" fill="#ffffff" stroke="#24483f" strokeWidth="2" />
        <g fill="#24483f">
          <rect x="26" y="30" width="6" height="6" />
          <rect x="36" y="30" width="6" height="6" opacity="0.7" />
          <rect x="46" y="30" width="6" height="6" opacity="0.4" />
          <rect x="26" y="40" width="6" height="6" opacity="0.7" />
          <rect x="36" y="40" width="6" height="6" />
          <rect x="46" y="40" width="6" height="6" opacity="0.7" />
          <rect x="26" y="50" width="6" height="6" opacity="0.4" />
          <rect x="36" y="50" width="6" height="6" opacity="0.7" />
          <rect x="46" y="50" width="6" height="6" />
        </g>
        <line x1="74" y1="74" x2="92" y2="92" stroke="#24483f" strokeWidth="3" strokeLinecap="round" />
      </g>
      <text x="200" y="148" fill="#24483f" fontSize="11" fontFamily="Inter, system-ui" fontWeight="600">3x crisp</text>
    </svg>
  );
}

export function TeamCollaborationArt(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 320 180" aria-hidden="true" {...props}>
      <defs>
        <linearGradient id="mk-art-4" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#eef3f0" />
          <stop offset="100%" stopColor="#ddeae3" />
        </linearGradient>
      </defs>
      <rect width="320" height="180" rx="16" fill="url(#mk-art-4)" />
      <rect x="60" y="30" width="200" height="120" rx="10" fill="#ffffff" stroke="#c7d3cc" />
      <g stroke="#24483f" strokeWidth="1.4" fill="none" opacity="0.8">
        <rect x="80" y="50" width="60" height="34" rx="4" />
        <rect x="160" y="50" width="60" height="34" rx="4" />
        <path d="M140 67 H 160" />
        <rect x="120" y="96" width="60" height="34" rx="4" />
        <path d="M110 84 V 96 M 190 84 V 96" />
      </g>
      <g>
        <circle cx="40" cy="44" r="14" fill="#24483f" />
        <text x="40" y="48" textAnchor="middle" fill="#ffffff" fontSize="11" fontFamily="Inter, system-ui" fontWeight="600">A</text>
        <circle cx="280" cy="60" r="14" fill="#2f7a5f" />
        <text x="280" y="64" textAnchor="middle" fill="#ffffff" fontSize="11" fontFamily="Inter, system-ui" fontWeight="600">B</text>
        <circle cx="260" cy="140" r="14" fill="#8a5a00" />
        <text x="260" y="144" textAnchor="middle" fill="#ffffff" fontSize="11" fontFamily="Inter, system-ui" fontWeight="600">C</text>
      </g>
      <g stroke="#b3382c" strokeWidth="1.4" strokeDasharray="3 3" opacity="0.7">
        <path d="M54 44 C 90 44, 90 60, 110 60" />
        <path d="M266 60 C 230 60, 230 60, 200 67" />
      </g>
    </svg>
  );
}

export function AgentPreviewArt(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 640 360" aria-hidden="true" {...props}>
      <defs>
        <linearGradient id="mk-agent-bg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#f7f8f5" />
          <stop offset="100%" stopColor="#e8f0ec" />
        </linearGradient>
        <linearGradient id="mk-agent-accent" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#24483f" />
          <stop offset="100%" stopColor="#2f7a5f" />
        </linearGradient>
      </defs>
      <rect width="640" height="360" rx="18" fill="url(#mk-agent-bg)" stroke="#c7d3cc" />
      <rect x="24" y="24" width="300" height="312" rx="12" fill="#ffffff" stroke="#c7d3cc" />
      <g>
        <rect x="24" y="24" width="300" height="36" rx="12" fill="#f1f4f1" />
        {["Chat", "Agents", "History"].map((t, i) => (
          <g key={t}>
            <text x={56 + i * 86} y="47" fill={i === 1 ? "#17231f" : "#52645d"} fontSize="12" fontFamily="Inter, system-ui" fontWeight={i === 1 ? 600 : 500}>{t}</text>
            {i === 1 && <rect x={44 + i * 86} y="56" width="56" height="2" rx="1" fill="#24483f" />}
          </g>
        ))}
      </g>
      <rect x="40" y="76" width="268" height="44" rx="8" fill="#f7f8f5" stroke="#dde5e0" />
      <text x="52" y="94" fill="#52645d" fontSize="11" fontFamily="Inter, system-ui">"add redis cache between api and db"</text>
      <text x="52" y="110" fill="#24483f" fontSize="10" fontFamily="Inter, system-ui" fontWeight="600">sample prompt</text>
      {["Describe", "Analyze", "Generate", "Validate", "Keep in sync", "Review"].map((s, i) => (
        <g key={s} transform={`translate(40,${132 + i * 30})`}>
          <circle cx="10" cy="10" r="8" fill={i < 5 ? "url(#mk-agent-accent)" : "#ffffff"} stroke={i < 5 ? "none" : "#c7d3cc"} />
          {i < 5 && <path d="M6 10 L 9 13 L 14 7" fill="none" stroke="#ffffff" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />}
          <text x="26" y="14" fill="#17231f" fontSize="11" fontFamily="Inter, system-ui" fontWeight="500">{s}</text>
          <rect x="200" y="2" width="60" height="16" rx="8" fill={i < 5 ? "#e8f0ec" : "#f1f4f1"} />
          <text x="230" y="14" textAnchor="middle" fill={i < 5 ? "#24483f" : "#52645d"} fontSize="9" fontFamily="Inter, system-ui" fontWeight="600">{i < 5 ? "done" : "pending"}</text>
        </g>
      ))}
      <rect x="344" y="24" width="272" height="312" rx="12" fill="#ffffff" stroke="#c7d3cc" />
      <text x="360" y="48" fill="#17231f" fontSize="12" fontFamily="Inter, system-ui" fontWeight="600">architecture</text>
      <g stroke="#24483f" strokeWidth="1.6" fill="none">
        <rect x="368" y="64" width="80" height="36" rx="6" fill="#e8f0ec" stroke="#24483f" />
        <rect x="488" y="64" width="80" height="36" rx="6" fill="#e8f0ec" stroke="#24483f" />
        <rect x="428" y="132" width="80" height="36" rx="6" fill="#e8f0ec" stroke="#24483f" />
        <path d="M448 100 V 132 M 448 100 H 528 V 100" />
        <path d="M448 82 H 488" />
      </g>
      <g fill="#24483f" fontSize="10" fontFamily="Inter, system-ui" fontWeight="600">
        <text x="408" y="86" textAnchor="middle">api</text>
        <text x="528" y="86" textAnchor="middle">db</text>
        <text x="468" y="154" textAnchor="middle">cache</text>
      </g>
      <g fill="#52645d" fontSize="10" fontFamily="Inter, system-ui">
        <text x="360" y="200">illustrative agent workflow</text>
        <text x="360" y="218">not a built-in chat endpoint</text>
      </g>
      <rect x="360" y="240" width="240" height="8" rx="4" fill="#f1f4f1" />
      <rect x="360" y="256" width="180" height="8" rx="4" fill="#f1f4f1" />
      <rect x="360" y="272" width="210" height="8" rx="4" fill="#f1f4f1" />
    </svg>
  );
}
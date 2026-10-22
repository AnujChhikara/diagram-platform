import type { Glyph, Provider } from "@dg/model";

const RING = (cx: number, cy: number, r: number): string => `M${cx - r} ${cy}a${r} ${r} 0 1 0 ${r * 2} 0a${r} ${r} 0 1 0 ${-r * 2} 0`;

export const GLYPH_PATHS: Record<Glyph, string> = {
  function: "M6 4h3.5l8.5 16M12.6 10.6L6.5 20",
  compute: "M6 6h12v12H6zM9.5 9.5h5v5h-5zM9.5 3v3M14.5 3v3M9.5 18v3M14.5 18v3M3 9.5h3M3 14.5h3M18 9.5h3M18 14.5h3",
  container: "M12 3l8 4.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9",
  cluster: `M12 2.8l8 4.6v9.2L12 21.2l-8-4.6V7.4z${RING(12, 12, 2.8)}M12 2.8v6.4M12 14.8v6.4M4 7.4l5.6 3.2M14.4 13.4l5.6 3.2M4 16.6l5.6-3.2M14.4 10.6l5.6-3.2`,
  bucket: "M4 6.5l2 13.5h12l2-13.5M4 6.5c0 1.7 3.6 3 8 3s8-1.3 8-3-3.6-3-8-3-8 1.3-8 3z",
  database: "M5 6c0-1.7 3.1-3 7-3s7 1.3 7 3-3.1 3-7 3-7-1.3-7-3zM5 6v12c0 1.7 3.1 3 7 3s7-1.3 7-3V6M5 12c0 1.7 3.1 3 7 3s7-1.3 7-3",
  cache: "M13 2.5L4.5 13.5h7l-1 8 8.5-11h-7z",
  queue: "M3 6h4v12H3zM10 6h4v12h-4zM17 6h4v12h-4z",
  topic: `${RING(12, 12, 2)}M8.2 8.2a5.4 5.4 0 0 0 0 7.6M15.8 8.2a5.4 5.4 0 0 1 0 7.6M5.3 5.3a9.5 9.5 0 0 0 0 13.4M18.7 5.3a9.5 9.5 0 0 1 0 13.4`,
  stream: "M3 7.5c3-3 6 3 9 0s6 3 9 0M3 12.5c3-3 6 3 9 0s6 3 9 0M3 17.5c3-3 6 3 9 0s6 3 9 0",
  warehouse: "M3.5 20.5h17M7 17v-6M12 17V6.5M17 17v-8",
  search: `${RING(10.5, 10.5, 6.5)}M15.3 15.3L21 21`,
  cdn: `${RING(12, 12, 9)}M3 12h18M12 3c2.4 2.5 3.6 5.5 3.6 9s-1.2 6.5-3.6 9c-2.4-2.5-3.6-5.5-3.6-9S9.6 5.5 12 3z`,
  balancer: "M3 12h5.5M8.5 12l5.5-6h6M8.5 12l5.5 6h6M17 3l3 3-3 3M17 15l3 3-3 3",
  gateway: "M7 4h10v16H7zM2.5 12h11M10.5 9l3 3-3 3M17 12h4.5",
  dns: "M12 3v18M5 5.5h11l3 3-3 3H5zM8 21h8",
  network: `${RING(12, 5, 2.5)}${RING(5, 19, 2.5)}${RING(19, 19, 2.5)}M10.8 7.2l-4.6 9.6M13.2 7.2l4.6 9.6M7.5 19h9`,
  auth: "M5 11h14v10H5zM8 11V7.5a4 4 0 0 1 8 0V11M12 14.5v3",
  secret: `${RING(7.5, 16, 4)}M10.4 13.1L20 3.5M16.5 7l3 3M14.3 9.2l2 2`,
  monitor: "M3 12h4l3-7 4 14 3-7h4",
  mail: "M3 5.5h18v13H3zM3 6.5l9 7 9-7",
  ai: "M11 3.5l2 6 6 2-6 2-2 6-2-6-6-2 6-2zM19 2.5v4M17 4.5h4",
  workflow: "M3.5 3.5h6v6h-6zM14.5 14.5h6v6h-6zM6.5 9.5v4a4 4 0 0 0 4 4h4",
  web: "M3 4.5h18v15H3zM3 9h18M6 6.8h.5M8.8 6.8h.5",
  mobile: "M7 2.5h10v19H7zM11 18h2",
  payment: "M2.5 6h19v12h-19zM2.5 10h19M6 14.5h4",
  media: "M4 10v4M8 7v10M12 4v16M16 7v10M20 10v4",
};

export const PROVIDER_COLOURS: Record<Provider, string> = {
  aws: "#e7700d",
  gcp: "#3b78e7",
  azure: "#0a6fc2",
  k8s: "#326ce5",
  tech: "#4a5868",
  generic: "#5a64c8",
};

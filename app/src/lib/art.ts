/** Deterministic ticket art. Same event data, same picture. No stock logos. */

function hash32(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function rng(seed: number) {
  let s = seed || 1;
  return () => {
    s = Math.imul(s ^ (s >>> 15), 1 | s);
    s ^= s + Math.imul(s ^ (s >>> 7), 61 | s);
    return ((s ^ (s >>> 14)) >>> 0) / 4294967296;
  };
}

const PALETTES = [
  ["#1c1915", "#8c3a2f", "#e7d7b8", "#3d5c4a"],
  ["#14202b", "#c46b3a", "#f3e6cf", "#2f5d62"],
  ["#241820", "#b85c38", "#f6ead7", "#4d6a4f"],
  ["#1a2420", "#d08a3c", "#f4efe4", "#6b3f4a"],
];

export function ticketSvg(opts: {
  seed: string;
  artist: string;
  title: string;
  venue: string;
  seat: string;
  dateLabel: string;
  punched?: boolean;
}): string {
  const h = hash32(opts.seed + opts.seat);
  const rand = rng(h);
  const palette = PALETTES[h % PALETTES.length];
  const [ink, accent, paper, moss] = palette;
  const rings = 4 + Math.floor(rand() * 3);
  const circles = Array.from({ length: rings }, (_, i) => {
    const cx = 210 + rand() * 70;
    const cy = 48 + rand() * 36;
    const r = 10 + rand() * 28;
    const stroke = i % 2 === 0 ? accent : moss;
    return `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${r.toFixed(1)}" fill="none" stroke="${stroke}" stroke-width="${(1 + rand() * 1.6).toFixed(2)}" opacity="0.7"/>`;
  }).join("");

  const bars = Array.from({ length: 16 }, (_, i) => {
    const x = 20 + i * 12;
    const height = 8 + rand() * 18;
    return `<rect x="${x}" y="${186 - height}" width="6" height="${height}" fill="${i % 3 === 0 ? accent : ink}" opacity="0.55"/>`;
  }).join("");

  const punch = opts.punched
    ? `<g transform="rotate(-18 250 70)">
         <rect x="188" y="48" width="124" height="36" rx="4" fill="none" stroke="${accent}" stroke-width="3"/>
         <text x="250" y="72" text-anchor="middle" font-family="Georgia, serif" font-size="16" fill="${accent}">PUNCHED</text>
       </g>`
    : "";

  const esc = (s: string) =>
    s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 200" role="img" aria-label="Ticket art for ${esc(opts.title)}">
  <rect width="320" height="200" rx="14" fill="${paper}"/>
  <rect x="8" y="8" width="304" height="184" rx="10" fill="none" stroke="${ink}" stroke-width="1.5"/>
  ${circles}
  <text x="20" y="28" font-family="Georgia, serif" font-size="11" fill="${ink}" letter-spacing="2">TICKETSERF</text>
  <text x="300" y="28" text-anchor="end" font-family="Georgia, serif" font-size="10" fill="${accent}">NO FEE LUNCH</text>
  <text x="20" y="108" font-family="Georgia, serif" font-size="18" fill="${ink}">${esc(opts.artist)}</text>
  <text x="20" y="128" font-family="ui-sans-serif, system-ui" font-size="11" fill="${ink}">${esc(opts.title)}</text>
  <text x="20" y="146" font-family="ui-sans-serif, system-ui" font-size="11" fill="${moss}">${esc(opts.venue)} · ${esc(opts.dateLabel)}</text>
  <text x="300" y="128" text-anchor="end" font-family="Georgia, serif" font-size="16" fill="${accent}">${esc(opts.seat)}</text>
  ${bars}
  ${punch}
</svg>`;
}

export function ticketDataUri(opts: Parameters<typeof ticketSvg>[0]): string {
  return `data:image/svg+xml;utf8,${encodeURIComponent(ticketSvg(opts))}`;
}

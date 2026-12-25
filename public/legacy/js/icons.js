// Line icons (24x24, stroke). Elements with data-ic="name" get the icon drawn inside them by paintIcons().
const P = {
  cc: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7 11h4M13 11h4M7 15h7"/>',
  style: '<path d="M4 20l6-16h1l6 16M7 14h7"/><path d="M18 8c1.5 1.5 2 3 2 4a2 2 0 01-4 0c0-1 .5-2.5 2-4z"/>',
  text: '<path d="M5 6V4h14v2M12 4v16M9 20h6"/>',
  film: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 4v16M17 4v16M3 9h4M3 15h4M17 9h4M17 15h4"/>',
  fx: '<path d="M12 3l1.8 4.7 4.7 1.8-4.7 1.8L12 16l-1.8-4.7-4.7-1.8 4.7-1.8z"/><path d="M19 15l.8 2.2 2.2.8-2.2.8L19 21l-.8-2.2-2.2-.8 2.2-.8z"/>',
  image: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="M21 15l-5-5L5 21"/>',
  cover: '<rect x="4" y="4" width="16" height="16" rx="2" stroke-dasharray="3 3"/><path d="M8 12h8"/>',
  undo: '<path d="M9 14L4 9l5-5"/><path d="M4 9h11a5 5 0 010 10h-3"/>',
  redo: '<path d="M15 14l5-5-5-5"/><path d="M20 9H9a5 5 0 000 10h3"/>',
  play: '<path d="M8 5l11 7-11 7z" fill="currentColor"/>',
  pause: '<path d="M8 5v14M16 5v14"/>',
  split: '<circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M20 4L8.1 15.9M14.5 14.5L20 20M8.1 8.1L12 12"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 00-1-1H5a1 1 0 00-1 1v10a1 1 0 001 1h3"/>',
  magnet: '<path d="M6 3v8a6 6 0 0012 0V3"/><path d="M6 7h4M14 7h4"/>',
  export: '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>',
  upload: '<path d="M12 16V4M7 9l5-5 5 5M5 20h14"/>',
  open: '<path d="M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2z"/>',
  gear: '<circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2.6"/><path d="M19.20 12.00L21.60 12.00M17.09 17.09L18.79 18.79M12.00 19.20L12.00 21.60M6.91 17.09L5.21 18.79M4.80 12.00L2.40 12.00M6.91 6.91L5.21 5.21M12.00 4.80L12.00 2.40M17.09 6.91L18.79 5.21" stroke-width="3.2"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 015 .5c0 1.5-2.5 2-2.5 3.5M12 17h.01"/>',
  rocket: '<path d="M5 15c-1 1-1.5 3.5-1.5 5.5 2 0 4.5-.5 5.5-1.5M9 15l-3-3c1.5-4 5-8 11-8 0 6-4 9.5-8 11z"/><circle cx="14.5" cy="9.5" r="1.5"/>',
  expand: '<path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/>',
  shrink: '<path d="M9 4v5H4M20 9h-5V4M15 20v-5h5M4 15h5v5"/>',
  star: '<path d="M12 3l2.6 5.6 6 .7-4.5 4.1 1.2 6L12 16.4 6.7 19.4l1.2-6L3.4 9.3l6-.7z"/>',
  pen: '<path d="M4 20h4L19 9l-4-4L4 16v4z"/><path d="M14 6l4 4"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
  back: '<path d="M15 18l-6-6 6-6"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/>',
  swap: '<path d="M4 7h13l-3-3M20 17H7l3 3"/>',
  blur: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="4"/>',
  square: '<rect x="4" y="4" width="16" height="16" rx="3"/>',
  series: '<path d="M4 4h16v16H4z"/><path d="M4 12h16M12 4v16"/>',
  mergeN: '<path d="M4 12h10M10 8l4 4-4 4M20 5v14"/>',
  in: '<path d="M6 4v16M10 12h10M14 8l-4 4 4 4"/>',
  out: '<path d="M18 4v16M4 12h10M10 8l4 4-4 4"/>',
  reset: '<path d="M4 12a8 8 0 1 0 3-6.3"/><path d="M4 4v4h4"/>',
  frameck: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M9 21V9"/>',
  clip: '<path d="M4 6h16M4 12h16M4 18h10"/><path d="M18 16l3 2-3 2z" fill="currentColor"/>',
  zoomin: '<path d="M12 5v14M5 12h14"/>',
  zoomout: '<path d="M5 12h14"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0014 0M12 18v3"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 010 18M12 3a14 14 0 000 18"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  wand: '<path d="M4 20L15 9M14 4v2M18 6l-1.5 1.5M20 10h-2M12 4.5l1 2.5 2.5 1-2.5 1-1 2.5-1-2.5L8.5 8l2.5-1z"/>',
  align: '<path d="M3 12h3l2-5 3 10 3-8 2 3h5"/>',
  left: '<path d="M14 6l-6 6 6 6"/>',
  right: '<path d="M10 6l6 6-6 6"/>',
  list: '<path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/>',
  palette: '<path d="M12 3a9 9 0 100 18c1 0 1.5-.8 1.2-1.7-.4-1.1.3-2.3 1.5-2.3H17a4 4 0 004-4c0-5-4-10-9-10z"/><circle cx="7.5" cy="11" r="1"/><circle cx="10" cy="7" r="1"/><circle cx="15" cy="7.5" r="1"/>',
  music: '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
  layers: '<path d="M12 3l9 5-9 5-9-5z"/><path d="M3 13l9 5 9-5"/>',
  eye: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  eyeoff: '<path d="M3 3l18 18M10.6 6.1A10 10 0 0112 6c6 0 10 6 10 6a17 17 0 01-3.2 3.8M6.6 6.6C3.8 8.4 2 12 2 12s4 7 10 7a9.8 9.8 0 005.4-1.6"/>',
  check: '<path d="M5 12l4 4 10-10"/>',
  cut: '<circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M8.1 8.1L20 20M8.1 15.9L20 4"/>',
  files: '<rect x="7" y="3" width="13" height="16" rx="2"/><path d="M4 7v12a2 2 0 002 2h10"/>',
  zap: '<path d="M13 2L4 14h7l-1 8 9-12h-7z"/>',
  center: '<path d="M12 3v18M5 12h14"/><rect x="8" y="8" width="8" height="8" rx="1"/>',
};
export function icon(name, size = 18) {
  const p = P[name] || "";
  return `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${p}</svg>`;
}
export function paintIcons(root = document) {
  root.querySelectorAll("[data-ic]").forEach(el => {
    if (el.dataset.icDone === el.dataset.ic) return;
    const old = el.querySelector(":scope > svg"); if (old) old.remove();
    el.insertAdjacentHTML("afterbegin", icon(el.dataset.ic, +el.dataset.icSize || 18));
    el.dataset.icDone = el.dataset.ic;
  });
}

// The app's own mark: a rounded square in the brand gradient with a play shape and two caption lines (original drawing)
export const LOGO = size => `<svg width="${size}" height="${size}" viewBox="0 0 64 64" aria-hidden="true">
<defs><linearGradient id="lg${size}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#6366f1"/><stop offset=".55" stop-color="#a855f7"/><stop offset="1" stop-color="#ec4899"/></linearGradient></defs>
<rect x="2" y="2" width="60" height="60" rx="18" fill="url(#lg${size})"/>
<path d="M25 15.5v19l15-9.5z" fill="#fff"/>
<rect x="14" y="41" width="36" height="5" rx="2.5" fill="#fff"/><rect x="20" y="49" width="24" height="4.5" rx="2.25" fill="#fff" opacity=".7"/>
</svg>`;

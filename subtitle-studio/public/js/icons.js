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
  gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M2 12h3M19 12h3M4.9 19.1L7 17M17 7l2.1-2.1"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 015 .5c0 1.5-2.5 2-2.5 3.5M12 17h.01"/>',
  rocket: '<path d="M5 15c-1 1-1.5 3.5-1.5 5.5 2 0 4.5-.5 5.5-1.5M9 15l-3-3c1.5-4 5-8 11-8 0 6-4 9.5-8 11z"/><circle cx="14.5" cy="9.5" r="1.5"/>',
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

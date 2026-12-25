// Timeline lanes: blocks that overlap in time go one under the other, so that every block can be seen and clicked.
// spans: [{ s, e }] in seconds. Returns { lane: [index per span], count }. Order of the spans is kept.
export function packLanes(spans) {
  const ends = [], lane = [];
  const order = spans.map((x, i) => i).sort((a, b) => spans[a].s - spans[b].s || spans[a].e - spans[b].e);
  for (const i of order) {
    const { s, e } = spans[i];
    let k = ends.findIndex(end => end <= s + 1e-6);
    if (k < 0) { k = ends.length; ends.push(e); } else ends[k] = e;
    lane[i] = k;
  }
  return { lane, count: Math.max(1, ends.length) };
}

// The rows of the timeline under the picture and sound rows, from top to bottom, with their height in lanes.
// Rows with nothing in them keep one empty lane, so that it is clear where a new item will go.
export function layoutRows(rows, top, laneH, gap) {
  let y = top;
  return rows.map(r => {
    const p = packLanes(r.items.map(x => ({ s: x.s, e: x.e })));
    const out = { ...r, top: y, lanes: p.count, lane: p.lane, height: p.count * laneH + (p.count - 1) * gap };
    y += out.height + gap;
    return out;
  }).concat([{ end: y }]);
}

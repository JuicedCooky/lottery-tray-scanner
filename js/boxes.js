// Boxes are { x, y, w, h } in image pixels.

export const MIN_SIDE = 12;

export function clampBox(box, width, height) {
  const w = Math.min(Math.max(box.w, MIN_SIDE), width);
  const h = Math.min(Math.max(box.h, MIN_SIDE), height);
  return {
    x: Math.round(Math.min(Math.max(box.x, 0), width - w)),
    y: Math.round(Math.min(Math.max(box.y, 0), height - h)),
    w: Math.round(w),
    h: Math.round(h),
  };
}

// Left to right, then top to bottom, tolerating rows that aren't perfectly level.
export function readingOrder(boxes) {
  if (!boxes.length) return [];
  const midY = (b) => b.y + b.h / 2;
  const heights = boxes.map((b) => b.h).sort((a, b) => a - b);
  const tolerance = heights[Math.floor(heights.length / 2)] / 2;
  const rows = [];
  for (const box of [...boxes].sort((a, b) => midY(a) - midY(b))) {
    const row = rows.at(-1);
    if (row && midY(box) - row.reduce((sum, b) => sum + midY(b), 0) / row.length < tolerance) row.push(box);
    else rows.push([box]);
  }
  return rows.flatMap((row) => row.sort((a, b) => a.x - b.x));
}

// Claude's answer -> boxes. `tickets` must be the list that was sent with the request.
export function boxesFromDetection(found, tickets, width, height) {
  if (!Array.isArray(found?.tickets)) throw new Error("Claude's answer had no ticket list. Try again.");
  const boxes = [];
  for (const t of found.tickets) {
    const corners = [t.x1, t.y1, t.x2, t.y2];
    if (!corners.every(Number.isFinite)) continue;
    const x1 = Math.max(Math.min(t.x1, t.x2), 0);
    const y1 = Math.max(Math.min(t.y1, t.y2), 0);
    const x2 = Math.min(Math.max(t.x1, t.x2), width);
    const y2 = Math.min(Math.max(t.y1, t.y2), height);
    if (x2 - x1 < MIN_SIDE || y2 - y1 < MIN_SIDE) continue;
    const match = Number.isInteger(t.list_number) ? tickets[t.list_number - 1] : undefined;
    boxes.push({
      ...clampBox({ x: x1, y: y1, w: x2 - x1, h: y2 - y1 }, width, height),
      printed: String(t.printed_text ?? ""),
      ticket: match ? { name: match.name, price: match.price } : null,
      confirmed: false,
    });
  }
  return readingOrder(boxes);
}

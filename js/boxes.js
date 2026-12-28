// A box outlines one ticket game in a tray. `points` holds its corners in image pixels, clockwise
// from the top left: [[x, y], ...]. `count` is how many copies are in the fan. Trays are photographed at an angle, so boxes are rarely upright.

export const MIN_SIDE = 12;

const clamp = (n, max) => Math.round(Math.min(Math.max(n, 0), max));

export const rectPoints = (x, y, w, h) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];

export function bounds(points) {
  const xs = points.map(([x]) => x);
  const ys = points.map(([, y]) => y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

// Convex, clockwise and big enough to grab.
export function isUsable(points) {
  const { w, h } = bounds(points);
  return w >= MIN_SIDE && h >= MIN_SIDE && points.every(([ax, ay], i) => {
    const [bx, by] = points[(i + 1) % 4];
    const [cx, cy] = points[(i + 2) % 4];
    return (bx - ax) * (cy - by) - (by - ay) * (cx - bx) > 0;
  });
}

export function movePoints(points, dx, dy, width, height) {
  const b = bounds(points);
  const mx = Math.min(Math.max(dx, -b.x), width - b.x - b.w);
  const my = Math.min(Math.max(dy, -b.y), height - b.y - b.h);
  return points.map(([x, y]) => [Math.round(x + mx), Math.round(y + my)]);
}

// Returns the points unchanged when the move would fold the box over itself.
export function moveCorner(points, corner, x, y, width, height) {
  const next = points.map((p, i) => (i === corner ? [clamp(x, width), clamp(y, height)] : p));
  return isUsable(next) ? next : points;
}

// Columns left to right, and within a column from the back of the tray to the front.
export function trayOrder(boxes) {
  const midY = (b) => b.points.reduce((sum, [, y]) => sum + y, 0);
  return [...boxes].sort((a, b) => a.column - b.column || midY(a) - midY(b));
}

// Claude's answer -> boxes. `tickets` must be the list that was sent with the request.
export function boxesFromDetection(found, tickets, width, height) {
  if (!Array.isArray(found?.tickets)) throw new Error("Claude's answer had no ticket list. Try again.");
  const boxes = [];
  for (const t of found.tickets) {
    const corners = [t.top_left, t.top_right, t.bottom_right, t.bottom_left];
    if (!corners.every((c) => Number.isFinite(c?.x) && Number.isFinite(c?.y))) continue;
    let points = corners.map((c) => [clamp(c.x, width), clamp(c.y, height)]);
    if (!isUsable(points)) {
      const b = bounds(points);
      points = rectPoints(b.x, b.y, b.w, b.h);
      if (!isUsable(points)) continue;
    }
    const match = Number.isInteger(t.list_number) ? tickets[t.list_number - 1] : undefined;
    boxes.push({
      points,
      column: Number.isInteger(t.column) ? t.column : 0,
      count: Number.isInteger(t.copies) && t.copies > 0 ? t.copies : 1,
      printed: String(t.printed_text ?? ""),
      ticket: match ? { name: match.name, price: match.price } : null,
      confirmed: false,
    });
  }
  return trayOrder(boxes);
}

// Copies of each game across trays, in first-seen order. Games without a name are listed
// by the text printed on them.
export function gameTotals(entries) {
  const totals = new Map();
  for (const { name, price, printedText, count } of entries) {
    const label = name ?? (printedText ? `${printedText} (no name)` : "No name");
    const key = JSON.stringify([label.toLowerCase(), price]);
    if (!totals.has(key)) totals.set(key, { label, price, count: 0 });
    totals.get(key).count += count;
  }
  return [...totals.values()];
}

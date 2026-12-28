import { ticketKey } from "./parse.js";

// Tickets of each game: the pasted number plus the copies scanned in the trays. Every game on the
// list is included, then scanned games that aren't on it, by the text printed on them if unnamed.
export function gameTotals(list, entries) {
  const totals = new Map();
  const row = (name, price) => {
    const key = ticketKey({ name, price });
    if (!totals.has(key)) totals.set(key, { name, price, pasted: 0, scanned: 0, total: 0 });
    return totals.get(key);
  };
  for (const t of list) row(t.name, t.price).pasted += t.count;
  for (const e of entries) {
    row(e.name ?? (e.printedText ? `${e.printedText} (no name)` : "No name"), e.price).scanned += e.count;
  }
  for (const t of totals.values()) t.total = t.pasted + t.scanned;
  return [...totals.values()];
}

export const sumOf = (rows, field) => rows.reduce((sum, r) => sum + r[field], 0);

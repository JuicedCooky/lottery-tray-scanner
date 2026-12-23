// Turns cells pasted from Excel into [{ name, price }]. price is a number or null.

// Scratch tickets top out around $100. Anything larger is part of the name ("$1,000,000 Bonus").
const MAX_PRICE = 100;

const AMOUNT = String.raw`(?:C?A?\$\s*(\d+(?:\.\d{1,2})?)|(\d+(?:\.\d{1,2})?)\s*\$)`;
const PRICE_ONLY = new RegExp(`^(?:${AMOUNT}|(\\d+(?:\\.\\d{1,2})?))$`, "i");
const PRICE_LAST = new RegExp(`^(.*\\S)[\\s\\-:,|(\\[]+${AMOUNT}[)\\]]?$`, "i");
const PRICE_FIRST = new RegExp(`^${AMOUNT}(?:\\s*[-:|]\\s*|\\s+)(\\S.*)$`, "i");
const HEADER = /^(?:lottery\s+|scratch\s+)?(?:tickets?|games?|products?|names?)(?:\s+names?)?$/i;

const asPrice = (...values) => {
  const found = values.find((v) => v !== undefined);
  const n = Number(found);
  return found !== undefined && n > 0 && n <= MAX_PRICE ? n : null;
};

export function parsePriceOnly(text) {
  const m = PRICE_ONLY.exec(text.trim());
  return m ? asPrice(m[1], m[2], m[3]) : null;
}

export function splitNameAndPrice(text) {
  const last = PRICE_LAST.exec(text);
  if (last) {
    const price = asPrice(last[2], last[3]);
    const name = last[1].replace(/[\s\-:,|]+$/, "");
    if (price !== null && name) return { name, price };
  }
  const first = PRICE_FIRST.exec(text);
  if (first) {
    const price = asPrice(first[1], first[2]);
    if (price !== null) return { name: first[3].trim(), price };
  }
  return { name: text, price: null };
}

// Excel copies cells as TSV. A cell holding a line break or tab is wrapped in quotes.
export function parseCells(text) {
  const rows = [];
  let row = [];
  let cell = "";
  let quoted = false;
  const endCell = () => {
    row.push(cell.replace(/\s+/g, " ").trim());
    cell = "";
  };
  const endRow = () => {
    endCell();
    rows.push(row);
    row = [];
  };
  const src = text.replace(/\r\n?/g, "\n");
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"' && cell === "" && /"(?:\t|\n|$)/.test(src.slice(i + 1))) quoted = true;
    else if (c === "\t") endCell();
    else if (c === "\n") endRow();
    else cell += c;
  }
  endRow();
  return rows;
}

export const ticketKey = (t) => `${t.name.toLowerCase()}|${t.price ?? ""}`;

export function dedupe(tickets) {
  const seen = new Set();
  return tickets.filter((t) => {
    const key = ticketKey(t);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function parseTickets(text) {
  const rows = parseCells(text)
    .map((cells) => cells.filter(Boolean))
    .filter((cells) => cells.length);
  if (rows.length && HEADER.test(rows[0][0])) rows.shift();

  // A price alone on a row is a heading when the column starts with one ("$5" then its tickets).
  // Otherwise it belongs to the ticket just above it.
  const priceIsHeading = rows.length > 0 && rows[0].every((c) => parsePriceOnly(c) !== null);
  let heading = null;
  const tickets = [];
  for (const cells of rows) {
    const nameCell = cells.find((c) => parsePriceOnly(c) === null);
    const priceCell = cells.find((c) => parsePriceOnly(c) !== null);
    const price = priceCell === undefined ? null : parsePriceOnly(priceCell);
    if (nameCell === undefined) {
      if (priceIsHeading) heading = price;
      else if (tickets.at(-1).price === null) tickets.at(-1).price = price;
      continue;
    }
    const ticket = splitNameAndPrice(nameCell);
    if (price !== null) ticket.price = price;
    ticket.price ??= heading;
    tickets.push(ticket);
  }
  return dedupe(tickets);
}

export const formatPrice = (price) =>
  price === null || price === undefined ? "" : `$${Number.isInteger(price) ? price : price.toFixed(2)}`;

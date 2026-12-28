// Turns cells pasted from Excel into [{ name, price, count }]. A plain number is how many tickets
// there are. Only an amount written as money ("$5", "5.00") is a price; price is null without one.

// Scratch tickets top out around $100. Anything larger is part of the name ("$1,000,000 Bonus").
const MAX_PRICE = 100;

const AMOUNT = String.raw`(?:C?A?\$\s*(\d+(?:\.\d{1,2})?)|(\d+(?:\.\d{1,2})?)\s*\$)`;
const PRICE_ONLY = new RegExp(`^(?:${AMOUNT}|(\\d+(?:\\.\\d{1,2})?))$`, "i");
const PRICE_LAST = new RegExp(`^(.*\\S)[\\s\\-:,|(\\[]+${AMOUNT}[)\\]]?$`, "i");
const PRICE_FIRST = new RegExp(`^${AMOUNT}(?:\\s*[-:|]\\s*|\\s+)(\\S.*)$`, "i");
const HEADER = /^(?:lottery\s+|scratch\s+)?(?:tickets?|games?|products?|names?)(?:\s+names?)?$/i;

const MONEY_CELL = new RegExp(`^(?:${AMOUNT}|(\\d+\\.\\d{2}))$`, "i");
const NUMBER = String.raw`\d{1,3}(?:,\d{3})+|\d+`;
const COUNT_CELL = new RegExp(`^(?:${NUMBER})$`);
const COUNT_HEADER = /^(?:qty|quantity|count|total|(?:number|no\.?|#) of tickets|prices?|cost)$/i;
// "Crossword, 12", "Crossword - 12", "Crossword x12" or "Crossword (12)"
const COUNT_LAST = new RegExp(`^(.*\\S)(?:(?<!\\d)\\s*[,:|]\\s*|[,:|]\\s+|\\s[-–x×]\\s*|\\s*\\()(${NUMBER})\\)?$`, "i");
// "Crossword 12", which could also be a name such as "Lucky 7"
const SPACE_COUNT = new RegExp(`^(.*\\S)\\s(${NUMBER})$`);

const asCount = (text) => Number(text.replaceAll(",", ""));

const asPrice = (...values) => {
  const found = values.find((v) => v !== undefined);
  const n = Number(found);
  return found !== undefined && n > 0 && n <= MAX_PRICE ? n : null;
};

export function parsePriceOnly(text) {
  const m = PRICE_ONLY.exec(text.trim());
  return m ? asPrice(m[1], m[2], m[3]) : null;
}

function splitNameAndPrice(text) {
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

// Rows for the same game become one, with their counts added up.
export function combine(tickets) {
  const byKey = new Map();
  for (const t of tickets) {
    const same = byKey.get(ticketKey(t));
    if (same) same.count += t.count;
    else byKey.set(ticketKey(t), { ...t });
  }
  return [...byKey.values()];
}

// Adds pasted tickets to a list. A game already on the list takes the newly pasted count.
export function mergeInto(list, pasted) {
  const byKey = new Map(list.map((t) => [ticketKey(t), t]));
  for (const t of pasted) byKey.set(ticketKey(t), t);
  return [...byKey.values()];
}

const priceOf = (cell) => {
  const m = MONEY_CELL.exec(cell);
  return m ? asPrice(m[1], m[2], m[3]) : null;
};
const isCount = (cell) => COUNT_CELL.test(cell);
const isName = (cell) => !isCount(cell) && priceOf(cell) === null;

export function parseTickets(text) {
  const rows = parseCells(text)
    .map((cells) => cells.filter(Boolean))
    .filter((cells) => cells.length);
  if (rows.length && (HEADER.test(rows[0][0]) || rows[0].some((c) => COUNT_HEADER.test(c)))) rows.shift();

  // "Lucky 7" is only read as 7 tickets when every row ends in a number and none has its own number cell.
  const spaceCounts = rows.length > 1 && rows.every((cells) => {
    const names = cells.filter(isName);
    return names.length > 0 && !cells.some(isCount) && SPACE_COUNT.test(names[0]);
  });

  // A price alone on a row is a heading when the column starts with one ("$5" then its tickets).
  // Otherwise numbers on their own row belong to the ticket just above.
  let heading = null;
  const priceIsHeading = rows.length > 0 && rows[0].every((c) => priceOf(c) !== null);
  const tickets = [];
  for (const cells of rows) {
    const at = cells.findIndex(isName);
    const price = cells.map(priceOf).find((p) => p !== null) ?? null;
    if (at < 0) {
      const above = tickets.at(-1);
      const count = cells.find(isCount);
      if (price !== null && priceIsHeading) heading = price;
      else if (above) above.price ??= price;
      if (above && count !== undefined) above.count ??= asCount(count);
      continue;
    }
    // The number after the name is the count; one before it is more likely a game number.
    let count = cells.slice(at + 1).find(isCount) ?? cells.find(isCount);
    let name = cells[at];
    const joined = count === undefined && (COUNT_LAST.exec(name) ?? (spaceCounts ? SPACE_COUNT.exec(name) : null));
    if (joined) [, name, count] = joined;
    const ticket = splitNameAndPrice(name);
    tickets.push({
      name: ticket.name,
      price: price ?? ticket.price ?? heading,
      count: count === undefined ? null : asCount(count),
    });
  }
  return combine(tickets.map((t) => ({ ...t, count: t.count ?? 0 })));
}

export const formatPrice = (price) =>
  price === null || price === undefined ? "" : `$${Number.isInteger(price) ? price : price.toFixed(2)}`;

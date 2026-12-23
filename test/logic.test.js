import assert from "node:assert/strict";
import { test } from "node:test";
import { boxesFromDetection, readingOrder } from "../js/boxes.js";
import { repoFromLocation } from "../js/github.js";
import { claudeSize } from "../js/image.js";
import { parseTickets } from "../js/parse.js";

const pairs = (text) => parseTickets(text).map((t) => [t.name, t.price]);

test("plain column, header, blanks and duplicates", () => {
  assert.deepEqual(pairs("Ticket Name\r\nCrossword\r\n\r\nBingo\r\nCrossword\r\n"), [["Crossword", null], ["Bingo", null]]);
  assert.deepEqual(pairs(""), []);
});

test("price inside the cell", () => {
  assert.deepEqual(pairs("Crossword $3\nBingo - $5.00\nLucky 7s ($2)\n$10 Gold Rush\nInstant 4$\nHalf $2.50"), [
    ["Crossword", 3], ["Bingo", 5], ["Lucky 7s", 2], ["Gold Rush", 10], ["Instant", 4], ["Half", 2.5],
  ]);
});

test("prize amounts and numbers stay in the name", () => {
  assert.deepEqual(pairs("$1,000,000 Bonus $20\nWin $500,000\n7 11 21\n$500 Frenzy"), [
    ["$1,000,000 Bonus", 20], ["Win $500,000", null], ["7 11 21", null], ["$500 Frenzy", null],
  ]);
});

test("price in a second column", () => {
  assert.deepEqual(pairs("Name\tPrice\nCrossword\t$3.00\nBingo\t5"), [["Crossword", 3], ["Bingo", 5]]);
});

test("price on its own row", () => {
  assert.deepEqual(pairs("Crossword\n$3\nBingo\n$5"), [["Crossword", 3], ["Bingo", 5]]);
  assert.deepEqual(pairs("$2\nA\nB\n$5\nC"), [["A", 2], ["B", 2], ["C", 5]]);
});

test("quoted cells with line breaks", () => {
  assert.deepEqual(pairs('"Super\nCrossword"\t$5\n"The ""Big"" One"\n"Lucky" Dog'), [
    ["Super Crossword", 5], ['The "Big" One', null], ['"Lucky" Dog', null],
  ]);
});

test("image size matches the documented examples and always fits", () => {
  assert.deepEqual(claudeSize(1000, 800), [1000, 800]);
  for (const [w, h] of [[4032, 3024], [3024, 4032], [8000, 1000]]) {
    const [a, b] = claudeSize(w, h);
    assert.ok(Math.ceil(a / 28) * Math.ceil(b / 28) <= 4784 && Math.max(a, b) <= 2576);
    assert.ok(Math.abs(a / b - w / h) < 0.02);
  }
});

test("reading order tolerates uneven rows", () => {
  const b = (id, x, y) => ({ id, x, y, w: 90, h: 100 });
  assert.deepEqual(readingOrder([b(4, 100, 125), b(2, 100, 0), b(3, 0, 130), b(1, 0, 12)]).map((x) => x.id), [1, 2, 3, 4]);
});

test("detections are clamped, matched and filtered", () => {
  const t = (o) => ({ printed_text: "x", x1: 0, y1: 0, x2: 50, y2: 50, list_number: null, ...o });
  const list = [{ name: "A", price: 2 }];
  const out = boxesFromDetection(
    { tickets: [t({ list_number: 1, x2: 900 }), t({ list_number: 9, y1: 100, y2: 190 }), t({ x2: 3 }), t({ x1: null })] },
    list, 200, 200,
  );
  assert.equal(out.length, 2);
  assert.equal(out[0].w, 200);
  assert.deepEqual(out[0].ticket, { name: "A", price: 2 });
  assert.equal(out[1].ticket, null);
  assert.throws(() => boxesFromDetection({}, list, 10, 10));
});

test("repository from the page address", () => {
  assert.equal(repoFromLocation({ hostname: "me.github.io", pathname: "/trays/" }), "me/trays");
  assert.equal(repoFromLocation({ hostname: "me.github.io", pathname: "/" }), "me/me.github.io");
  assert.equal(repoFromLocation({ hostname: "localhost", pathname: "/" }), "");
});

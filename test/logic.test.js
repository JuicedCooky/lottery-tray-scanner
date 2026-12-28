import assert from "node:assert/strict";
import { test } from "node:test";
import { boxesFromDetection, gameTotals, isUsable, moveCorner, movePoints, rectPoints } from "../js/boxes.js";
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

const at = (x, y) => ({ x, y });
const found = (o) => ({
  column: 1, printed_text: "x", list_number: null,
  top_left: at(40, 0), top_right: at(90, 10), bottom_right: at(60, 90), bottom_left: at(5, 80), ...o,
});

test("detections keep their slant, and are matched and clamped", () => {
  const list = [{ name: "A", price: 2 }];
  const out = boxesFromDetection({ tickets: [found({ list_number: 1, copies: 7, top_right: at(900, 10) }), found({ list_number: 9, copies: 0 })] }, list, 200, 200);
  assert.deepEqual(out[0].points, [[40, 0], [200, 10], [60, 90], [5, 80]]);
  assert.deepEqual(out[0].ticket, { name: "A", price: 2 });
  assert.equal(out[1].ticket, null);
  assert.deepEqual(out.map((b) => b.count), [7, 1]);
  assert.throws(() => boxesFromDetection({}, list, 10, 10));
});

test("detections go column by column, back to front", () => {
  const low = { top_left: at(40, 100), top_right: at(90, 110), bottom_right: at(60, 190), bottom_left: at(5, 180) };
  const out = boxesFromDetection({ tickets: [
    found({ column: 2, printed_text: "c" }), found({ ...low, printed_text: "b" }), found({ printed_text: "a" }),
  ] }, [], 200, 200);
  assert.deepEqual(out.map((b) => b.printed), ["a", "b", "c"]);
});

test("crossed corners become a rectangle and specks are dropped", () => {
  const out = boxesFromDetection({ tickets: [
    found({ top_left: at(90, 10), top_right: at(40, 0) }),
    found({ top_left: at(1, 1), top_right: at(4, 1), bottom_right: at(4, 4), bottom_left: at(1, 4) }),
    found({ top_left: null }),
  ] }, [], 200, 200);
  assert.equal(out.length, 1);
  assert.ok(isUsable(out[0].points));
});

test("editing stays inside the photo and never folds a box", () => {
  const box = rectPoints(10, 10, 50, 50);
  assert.deepEqual(movePoints(box, -40, 500, 100, 100), rectPoints(0, 50, 50, 50));
  assert.deepEqual(moveCorner(box, 0, -5, 20, 100, 100)[0], [0, 20]);
  assert.equal(moveCorner(box, 0, 90, 90, 100, 100), box);
});

test("totals add up a game across trays and keep prices apart", () => {
  const e = (name, price, count, printedText = "") => ({ name, price, count, printedText });
  assert.deepEqual(
    gameTotals([e("Bingo", 3, 4), e("Plunko", 5, 7), e("Bingo", 3, 2), e("Bingo", 5, 1), e(null, null, 3, "Hit"), e(null, null, 1)])
      .map((t) => [t.label, t.price, t.count]),
    [["Bingo", 3, 6], ["Plunko", 5, 7], ["Bingo", 5, 1], ["Hit (no name)", null, 3], ["No name", null, 1]],
  );
});

test("repository from the page address", () => {
  assert.equal(repoFromLocation({ hostname: "me.github.io", pathname: "/trays/" }), "me/trays");
  assert.equal(repoFromLocation({ hostname: "me.github.io", pathname: "/" }), "me/me.github.io");
  assert.equal(repoFromLocation({ hostname: "localhost", pathname: "/" }), "");
});

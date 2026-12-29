import assert from "node:assert/strict";
import { test } from "node:test";
import { boxesFromDetection, isUsable, moveCorner, movePoints, rectPoints } from "../js/boxes.js";
import { repoFromLocation } from "../js/github.js";
import { claudeSize } from "../js/image.js";
import { mergeInto, parseTickets } from "../js/parse.js";
import { gameTotals } from "../js/totals.js";

const rows = (text) => parseTickets(text).map((t) => [t.name, t.count, t.price]);

test("name and number of tickets in two columns", () => {
  assert.deepEqual(rows("Ticket Name\tQty\r\nCrossword\t12\r\n\r\nBingo\t1,200\r\nPlunko\t0\r\nHit\r\n"),
    [["Crossword", 12, null], ["Bingo", 1200, null], ["Plunko", 0, null], ["Hit", 0, null]]);
  assert.deepEqual(rows(""), []);
});

test("a plain number is never a price, and a price is never a number of tickets", () => {
  assert.deepEqual(rows("Crossword\t5\nBingo\t$5\t8\nHit\t5.00\t3\nWild $10\t4"),
    [["Crossword", 5, null], ["Bingo", 8, 5], ["Hit", 3, 5], ["Wild", 4, 10]]);
  assert.deepEqual(rows("Crossword\n$3"), [["Crossword", 0, 3]]);
});

test("the number after the name wins over a game number before it", () => {
  assert.deepEqual(rows("2371\tCrossword\t12\n2372\tBingo\t7"), [["Crossword", 12, null], ["Bingo", 7, null]]);
});

test("a single column: number on its own row or in the same cell", () => {
  assert.deepEqual(rows("Crossword\n12\nBingo\n8"), [["Crossword", 12, null], ["Bingo", 8, null]]);
  assert.deepEqual(rows("Crossword, 12\nBingo - 8\nHit x5\nWild (3)\nPlunko: 4"),
    [["Crossword", 12, null], ["Bingo", 8, null], ["Hit", 5, null], ["Wild", 3, null], ["Plunko", 4, null]]);
  assert.deepEqual(rows("Crossword 12\nLucky 7 9"), [["Crossword", 12, null], ["Lucky 7", 9, null]]);
});

test("numbers that belong to a name stay in it", () => {
  assert.deepEqual(rows("Lucky 7\t4\n7 11 21\t6\n$1,000,000 Bonus\t2\nWin $500,000\t1"),
    [["Lucky 7", 4, null], ["7 11 21", 6, null], ["$1,000,000 Bonus", 2, null], ["Win $500,000", 1, null]]);
  assert.deepEqual(rows("Lucky 7\nWin $500,000\nBingo"),
    [["Lucky 7", 0, null], ["Win $500,000", 0, null], ["Bingo", 0, null]]);
});

test("price headings, repeated games and line breaks in cells", () => {
  assert.deepEqual(rows("$2\nA\t1\nB\t2\n$5\nC\t3"), [["A", 1, 2], ["B", 2, 2], ["C", 3, 5]]);
  assert.deepEqual(rows('"Super\nCrossword"\t5\nSuper Crossword\t4\n"The ""Big"" One"\t1'),
    [["Super Crossword", 9, null], ['The "Big" One', 1, null]]);
});

test("adding to a list updates games already on it", () => {
  const list = parseTickets("A\t1\nB\t2");
  assert.deepEqual(mergeInto(list, parseTickets("B\t9\nC\t3")).map((t) => [t.name, t.count]), [["A", 1], ["B", 9], ["C", 3]]);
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
  const out = boxesFromDetection({ tickets: [found({ list_number: 1, copies: [at(50, 5), at(45, 40), at(900, 70), at(null, 1)], top_right: at(900, 10) }), found({ list_number: 9, copies: [] })] }, list, 200, 200);
  assert.deepEqual(out[0].points, [[40, 0], [200, 10], [60, 90], [5, 80]]);
  assert.deepEqual(out[0].ticket, { name: "A", price: 2 });
  assert.equal(out[1].ticket, null);
  assert.deepEqual(out.map((b) => b.count), [3, 1]);
  assert.deepEqual(out[0].marks, [[50, 5], [45, 40], [200, 70]]);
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

test("scanned tickets add to the pasted number", () => {
  const e = (name, price, count, printedText = "") => ({ name, price, count, printedText });
  const list = [e("Bingo", null, 10), e("Plunko", 5, 2), e("Wild", null, 4)];
  assert.deepEqual(
    gameTotals(list, [e("Bingo", null, 4), e("Plunko", 5, 7), e("Bingo", null, 2), e(null, null, 3, "Hit")])
      .map((t) => [t.name, t.pasted, t.scanned, t.total]),
    [["Bingo", 10, 6, 16], ["Plunko", 2, 7, 9], ["Wild", 4, 0, 4], ["Hit (no name)", 0, 3, 3]],
  );
});

test("repository from the page address", () => {
  assert.equal(repoFromLocation({ hostname: "me.github.io", pathname: "/trays/" }), "me/trays");
  assert.equal(repoFromLocation({ hostname: "me.github.io", pathname: "/" }), "me/me.github.io");
  assert.equal(repoFromLocation({ hostname: "localhost", pathname: "/" }), "");
});

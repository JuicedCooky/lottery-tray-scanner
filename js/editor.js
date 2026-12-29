import { MIN_SIDE, bounds, moveCorner, movePoints, rectPoints } from "./boxes.js";

const NS = "http://www.w3.org/2000/svg";
const s = (tag, attrs) => {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  return el;
};

export const boxStatus = (box) => (!box.ticket ? "unnamed" : box.confirmed ? "named" : "suggested");

// Draws a photo with its ticket boxes. Without callbacks it is a read-only view.
export function createEditor(host, { onSelect, onChange, onAdd } = {}) {
  const editable = Boolean(onChange);
  const img = document.createElement("img");
  img.alt = "Tray photo";
  const svg = s("svg", { class: "boxes" });
  host.classList.add("stage");
  host.replaceChildren(img, svg);
  let photo = null;
  let boxes = [];
  let selected = null;
  let adding = false;
  let draft = null;
  new ResizeObserver(() => draw()).observe(host);

  const point = (event) => {
    const r = svg.getBoundingClientRect();
    return {
      x: ((event.clientX - r.left) / r.width) * photo.width,
      y: ((event.clientY - r.top) / r.height) * photo.height,
    };
  };

  function draw() {
    svg.replaceChildren();
    if (!photo || !host.clientWidth) return;
    svg.setAttribute("viewBox", `0 0 ${photo.width} ${photo.height}`);
    const px = photo.width / host.clientWidth; // image pixels per screen pixel
    let top = null; // the selection goes above its neighbours
    boxes.forEach((box, i) => {
      const g = s("g", { class: `box ${boxStatus(box)}${box === selected ? " selected" : ""}` });
      const outline = s("polygon", { class: "outline", points: box.points.join(" ") });
      const label = String(i + 1);
      const tagWidth = (label.length * 8 + 10) * px;
      const tagHeight = 19 * px;
      const x = Math.min(box.points[0][0], photo.width - tagWidth);
      const y = Math.min(box.points[0][1], photo.height - tagHeight);
      const text = s("text", { x: x + tagWidth / 2, y: y + 14 * px, "font-size": 13 * px });
      text.textContent = label;
      g.append(outline, s("rect", { class: "tag", x, y, width: tagWidth, height: tagHeight, rx: 3 * px }), text);
      if (onSelect) g.addEventListener("click", () => !adding && onSelect(box));
      if (editable && box === selected && !adding) {
        outline.classList.add("grab");
        outline.addEventListener("pointerdown", (e) => drag(e, box, null));
        box.points.forEach(([cx, cy], corner) => {
          const hit = s("circle", { cx, cy, r: 16 * px, class: "hit" });
          hit.addEventListener("pointerdown", (e) => drag(e, box, corner));
          g.append(s("circle", { cx, cy, r: 6 * px, class: "handle" }), hit);
        });
      }
      // Every counted ticket gets a dot, numbered on the selected game so the count can be checked.
      box.marks.forEach(([cx, cy], n) => {
        const big = box === selected || (!onSelect && !editable);
        g.append(s("circle", { cx, cy, r: (big ? 9 : 4) * px, class: "mark" }));
        if (!big) return;
        const number = s("text", { x: cx, y: cy + 4 * px, "font-size": 11 * px });
        number.textContent = String(n + 1);
        g.append(number);
      });
      if (box === selected) top = g;
      else svg.append(g);
    });
    if (top) svg.append(top);
    if (draft) svg.append(s("rect", { class: "draft", x: draft.x, y: draft.y, width: draft.w, height: draft.h }));
  }

  // Window listeners, because redrawing replaces the element that was pressed.
  function track(event, move, done) {
    event.preventDefault();
    event.stopPropagation();
    const id = event.pointerId;
    const onMove = (e) => e.pointerId === id && move(point(e));
    const end = (e) => {
      if (e.pointerId !== id) return;
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
      done(e.type === "pointerup");
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
  }

  function drag(event, box, corner) {
    const start = point(event);
    const from = box.points;
    let moved = false;
    track(
      event,
      (p) => {
        const dx = p.x - start.x;
        const dy = p.y - start.y;
        box.points = corner === null
          ? movePoints(from, dx, dy, photo.width, photo.height)
          : moveCorner(box.points, corner, from[corner][0] + dx, from[corner][1] + dy, photo.width, photo.height);
        moved = true;
        draw();
      },
      () => moved && onChange(box),
    );
  }

  svg.addEventListener("pointerdown", (event) => {
    if (!adding || !photo) return;
    const inside = (p) => ({
      x: Math.round(Math.min(Math.max(p.x, 0), photo.width)),
      y: Math.round(Math.min(Math.max(p.y, 0), photo.height)),
    });
    const a = inside(point(event));
    track(
      event,
      (p) => {
        const b = inside(p);
        draft = { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) };
        draw();
      },
      (finished) => {
        const box = draft;
        draft = null;
        if (finished && box && box.w >= MIN_SIDE && box.h >= MIN_SIDE) onAdd(rectPoints(box.x, box.y, box.w, box.h));
        else draw();
      },
    );
  });

  return {
    img,
    show(nextPhoto, nextBoxes, nextSelected = null) {
      if (photo?.url !== nextPhoto.url) img.src = nextPhoto.url;
      const reveal = nextSelected && nextSelected !== selected;
      photo = nextPhoto;
      boxes = nextBoxes;
      selected = nextSelected;
      host.style.aspectRatio = `${photo.width} / ${photo.height}`;
      draw();
      const scroller = host.parentElement;
      if (reveal && scroller.scrollHeight > scroller.clientHeight) {
        const scale = host.clientHeight / photo.height;
        const { y, h } = bounds(selected.points);
        const middle = (y + h / 2) * scale;
        scroller.scrollTo({ top: middle - scroller.clientHeight / 2 });
      }
    },
    setAdding(on) {
      adding = on;
      svg.classList.toggle("adding", on);
      draw();
    },
  };
}

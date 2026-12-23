import { MIN_SIDE, clampBox } from "./boxes.js";

const NS = "http://www.w3.org/2000/svg";
const s = (tag, attrs) => {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  return el;
};

export const boxStatus = (box) => (!box.ticket ? "unnamed" : box.confirmed ? "named" : "suggested");

const HANDLES = { nw: [0, 0], ne: [1, 0], sw: [0, 1], se: [1, 1] };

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
      const rect = s("rect", { x: box.x, y: box.y, width: box.w, height: box.h, rx: 3 * px });
      const label = String(i + 1);
      const tagWidth = (label.length * 8 + 10) * px;
      const text = s("text", { x: box.x + tagWidth / 2, y: box.y + 14 * px, "font-size": 13 * px });
      text.textContent = label;
      g.append(rect, s("rect", { class: "tag", x: box.x, y: box.y, width: tagWidth, height: 19 * px, rx: 3 * px }), text);
      if (onSelect) g.addEventListener("click", () => !adding && onSelect(box));
      if (editable && box === selected && !adding) {
        rect.classList.add("grab");
        rect.addEventListener("pointerdown", (e) => drag(e, box, null));
        for (const [name, [hx, hy]] of Object.entries(HANDLES)) {
          const at = { cx: box.x + hx * box.w, cy: box.y + hy * box.h };
          const hit = s("circle", { ...at, r: 16 * px, class: `hit ${name}` });
          hit.addEventListener("pointerdown", (e) => drag(e, box, [hx, hy]));
          g.append(s("circle", { ...at, r: 6 * px, class: "handle" }), hit);
        }
      }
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
    const from = { x: box.x, y: box.y, w: box.w, h: box.h };
    let moved = false;
    track(
      event,
      (p) => {
        const dx = p.x - start.x;
        const dy = p.y - start.y;
        const next = { ...from };
        if (!corner) {
          next.x += dx;
          next.y += dy;
        } else {
          const right = from.x + from.w;
          const bottom = from.y + from.h;
          const cx = Math.min(Math.max(corner[0] ? right + dx : from.x + dx, 0), photo.width);
          const cy = Math.min(Math.max(corner[1] ? bottom + dy : from.y + dy, 0), photo.height);
          next.w = Math.max(corner[0] ? cx - from.x : right - cx, MIN_SIDE);
          next.h = Math.max(corner[1] ? cy - from.y : bottom - cy, MIN_SIDE);
          if (!corner[0]) next.x = right - next.w;
          if (!corner[1]) next.y = bottom - next.h;
        }
        Object.assign(box, clampBox(next, photo.width, photo.height));
        moved = true;
        draw();
      },
      () => moved && onChange(box),
    );
  }

  svg.addEventListener("pointerdown", (event) => {
    if (!adding || !photo) return;
    const a = point(event);
    track(
      event,
      (b) => {
        draft = { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) };
        draw();
      },
      (finished) => {
        const box = draft;
        draft = null;
        if (finished && box && box.w >= MIN_SIDE && box.h >= MIN_SIDE) onAdd(clampBox(box, photo.width, photo.height));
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
        const middle = (selected.y + selected.h / 2) * scale;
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

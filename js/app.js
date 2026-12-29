import { bounds } from "./boxes.js";
import { MODEL, separateTickets } from "./claude.js";
import { $, h } from "./dom.js";
import { boxStatus, createEditor } from "./editor.js";
import { createStore, repoFromLocation } from "./github.js";
import { blobToBase64, loadPhoto } from "./image.js";
import { combine, formatPrice, mergeInto, parsePriceOnly, parseTickets, ticketKey } from "./parse.js";
import { gameTotals, sumOf } from "./totals.js";

const TICKETS_PATH = "data/tickets.json";
const INDEX_PATH = "data/scans/index.json";
const PAGES = ["scan", "tickets", "history"];
const KEYS = "tray-scanner";
const TURN = "tray-scanner-turn";

let settings = readSettings();
let store = createStore(settings);
let tickets = []; // the list being edited and used for naming
let ticketsDirty = false;
const trays = [null, null, null]; // { blob, url, width, height, boxes, state, error }
let current = 0;
let selected = null;
let adding = false;
let search = "";
let scanDirty = false;
let saving = false;

/* ---------- Settings ---------- */

function readSettings() {
  const raw = localStorage.getItem(KEYS) ?? sessionStorage.getItem(KEYS);
  const saved = raw ? JSON.parse(raw) : {};
  return {
    claudeKey: saved.claudeKey ?? "",
    token: saved.token ?? "",
    repo: saved.repo || repoFromLocation(location),
    remember: saved.remember ?? false,
  };
}

function openSettings() {
  $("#set-claude").value = settings.claudeKey;
  $("#set-github").value = settings.token;
  $("#set-repo").value = settings.repo;
  $("#set-remember").checked = settings.remember;
  $("#settings").returnValue = "";
  $("#settings").showModal();
}

$("#open-settings").addEventListener("click", openSettings);
$("#settings").addEventListener("close", async () => {
  if ($("#settings").returnValue !== "save") return;
  settings = {
    claudeKey: $("#set-claude").value.trim(),
    token: $("#set-github").value.trim(),
    repo: $("#set-repo").value.trim(),
    remember: $("#set-remember").checked,
  };
  localStorage.removeItem(KEYS);
  sessionStorage.removeItem(KEYS);
  (settings.remember ? localStorage : sessionStorage).setItem(KEYS, JSON.stringify(settings));
  store = createStore(settings);
  notify("Settings saved.");
  if (!ticketsDirty) await loadTickets();
  showPage();
});

/* ---------- Shell ---------- */

function notify(text, isError = false) {
  const el = $("#notice");
  el.textContent = text;
  el.classList.toggle("error", isError);
  el.hidden = !text;
}

const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

function showPage() {
  const page = PAGES.includes(location.hash.slice(1)) ? location.hash.slice(1) : "scan";
  for (const id of PAGES) $(`#${id}`).hidden = id !== page;
  for (const a of document.querySelectorAll("nav a")) {
    if (a.hash === `#${page}`) a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
  }
  if (page === "scan") renderScan();
  if (page === "history") loadHistory();
}

window.addEventListener("hashchange", () => {
  notify("");
  showPage();
  scrollTo(0, 0);
});
window.addEventListener("beforeunload", (e) => {
  if (scanDirty || ticketsDirty) e.preventDefault();
});

async function save(button, label, work) {
  if (!settings.token || !settings.repo) {
    notify("Add your GitHub token and repository to save.", true);
    openSettings();
    return;
  }
  if (saving) return;
  saving = true;
  button.disabled = true;
  button.textContent = "Saving…";
  try {
    await work();
  } catch (error) {
    notify(`Not saved. ${error.message}`, true);
  } finally {
    saving = false;
    button.disabled = false;
    button.textContent = label;
  }
}

/* ---------- Ticket list ---------- */

async function loadTickets() {
  try {
    tickets = (await store.readJson(TICKETS_PATH))?.tickets ?? [];
  } catch (error) {
    notify(`Couldn't load the ticket list. ${error.message}`, true);
  }
  renderTickets();
}

function ticketsChanged() {
  ticketsDirty = true;
  renderTicketsState();
}

function renderTicketsState() {
  $("#tickets-empty").hidden = tickets.length > 0;
  $("#ticket-table").hidden = tickets.length === 0;
  $("#tickets-state").textContent = `${plural(tickets.length, "game")}, ${plural(sumOf(tickets, "count"), "ticket")}${ticketsDirty ? ", not saved yet" : ""}`;
}

function renderTickets() {
  $("#ticket-table tbody").replaceChildren(
    ...tickets.map((ticket) =>
      h("tr", {},
        h("td", {}, h("input", {
          value: ticket.name,
          "aria-label": "Ticket name",
          oninput: (e) => {
            ticket.name = e.target.value;
            ticketsChanged();
          },
        })),
        h("td", {}, h("input", {
          value: formatPrice(ticket.price),
          "aria-label": `Price of ${ticket.name}`,
          inputmode: "decimal",
          onchange: (e) => {
            ticket.price = parsePriceOnly(e.target.value);
            e.target.value = formatPrice(ticket.price);
            ticketsChanged();
          },
        })),
        h("td", {}, h("input", {
          type: "number",
          min: 0,
          value: ticket.count,
          "aria-label": `Number of ${ticket.name} tickets`,
          inputmode: "numeric",
          onchange: (e) => {
            const count = Math.round(Number(e.target.value));
            if (count >= 0) ticket.count = count;
            e.target.value = ticket.count;
            ticketsChanged();
          },
        })),
        h("td", {}, h("button", {
          type: "button",
          "aria-label": `Remove ${ticket.name}`,
          onclick: () => {
            tickets = tickets.filter((t) => t !== ticket);
            ticketsChanged();
            renderTickets();
          },
        }, "Remove")),
      ),
    ),
  );
  renderTicketsState();
}

function renderPasteCount() {
  const text = $("#paste").value;
  const found = parseTickets(text);
  $("#paste-count").textContent = text.trim() ? `${plural(found.length, "game")}, ${plural(sumOf(found, "count"), "ticket")} found` : "";
  $("#paste-replace").disabled = $("#paste-add").disabled = found.length === 0;
}

function usePaste(keep) {
  tickets = mergeInto(keep, parseTickets($("#paste").value));
  $("#paste").value = "";
  renderPasteCount();
  ticketsChanged();
  renderTickets();
  notify("Check the names and numbers below, then save the ticket list.");
}

$("#paste").addEventListener("input", renderPasteCount);
$("#paste-replace").addEventListener("click", () => usePaste([]));
$("#paste-add").addEventListener("click", () => usePaste(tickets));
$("#save-tickets").addEventListener("click", (e) =>
  save(e.currentTarget, "Save ticket list", async () => {
    const list = savedList();
    const before = JSON.stringify(tickets);
    const content = JSON.stringify({ updatedAt: new Date().toISOString(), tickets: list }, null, 2) + "\n";
    await store.commit(`Update ticket list (${plural(list.length, "game")})`, async () => ({ [TICKETS_PATH]: content }));
    if (JSON.stringify(tickets) === before) {
      tickets = list;
      ticketsDirty = false;
    }
    renderTickets();
    notify("Ticket list saved. Other visitors see it once GitHub Pages updates, usually within a few minutes.");
  }),
);

/* ---------- Totals ---------- */

const savedList = () =>
  combine(tickets.map((t) => ({ name: t.name.trim(), price: t.price, count: t.count })).filter((t) => t.name));

function totalsTable(totals) {
  const numbers = ["pasted", "scanned", "total"];
  return h("table", { class: "report totals" },
    h("thead", {}, h("tr", {}, h("th", {}, "Game"), h("th", {}, "Pasted"), h("th", {}, "Scanned"), h("th", {}, "Total"))),
    h("tbody", {}, totals.map((t) => h("tr", {},
      h("td", {}, `${t.name} ${formatPrice(t.price)}`), numbers.map((n) => h("td", {}, String(t[n])))))),
    h("tfoot", {}, h("tr", {},
      h("th", { scope: "row" }, "All games"), numbers.map((n) => h("td", {}, String(sumOf(totals, n)))))),
  );
}

/* ---------- Scan ---------- */

const editor = createEditor($("#editor"), {
  onSelect: (box) => select(box),
  onChange: () => {
    scanDirty = true;
    renderScan();
  },
  onAdd: (points) => {
    const tray = trays[current];
    const box = { points, column: null, count: 1, marks: [], printed: "", ticket: null, confirmed: false };
    tray.boxes = [...tray.boxes, box];
    scanDirty = true;
    adding = false;
    select(box);
  },
});

const allBoxes = () => trays.flatMap((t) => t?.boxes ?? []);

// A box as it is written to scan.json.
const toEntry = (box) => ({
  name: box.ticket?.name ?? null,
  price: box.ticket?.price ?? null,
  count: box.count,
  confirmed: box.confirmed,
  marks: box.marks,
  printedText: box.printed,
  column: box.column,
  corners: box.points,
});

function setCount(box, value) {
  const count = Math.round(Number(value));
  if (count >= 1) {
    box.count = count;
    scanDirty = true;
  }
  renderScan();
}

function select(box) {
  selected = box;
  search = "";
  renderScan();
}

function openTray(index) {
  current = index;
  adding = false;
  select(trays[index].boxes.find((b) => !b.confirmed) ?? null);
}

// Trays are normally photographed from behind the counter, so photos are turned unless told otherwise.
const turnPhotos = () => localStorage.getItem(TURN) !== "no";

async function turnPhoto() {
  const index = current;
  const tray = trays[index];
  localStorage.setItem(TURN, tray.turned ? "no" : "yes"); // new photos follow the last choice
  await usePhoto(index, tray.file, !tray.turned);
}

async function setPhoto(index, file) {
  const old = trays[index];
  if (old?.boxes.length && !confirm(`Replace the photo and remove the ${old.boxes.length === 1 ? "box" : `${old.boxes.length} boxes`} on tray ${index + 1}?`)) return;
  await usePhoto(index, file, turnPhotos());
}

async function usePhoto(index, file, turned) {
  const old = trays[index];
  try {
    const photo = await loadPhoto(file, turned);
    if (trays[index] !== old) return; // another photo was chosen meanwhile
    if (old) URL.revokeObjectURL(old.url);
    trays[index] = { ...photo, file, turned, url: URL.createObjectURL(photo.blob), boxes: [], state: "ready", error: "" };
    scanDirty = true;
    openTray(index);
  } catch (error) {
    notify(error.message, true);
  }
}

async function separate(indexes) {
  if (!settings.claudeKey) {
    notify("Add your Claude API key to separate tickets.", true);
    openSettings();
    return;
  }
  notify("");
  const list = tickets.map((t) => ({ ...t })).filter((t) => t.name.trim());
  await Promise.all(
    indexes.map(async (index) => {
      const tray = trays[index];
      tray.state = "working";
      tray.error = "";
      renderScan();
      try {
        const boxes = await separateTickets(tray, list, settings.claudeKey);
        if (trays[index] !== tray) return; // the photo was replaced meanwhile
        tray.boxes = boxes;
        tray.state = "done";
        scanDirty = true;
        if (index === current) selected = boxes[0] ?? null;
      } catch (error) {
        tray.state = "failed";
        tray.error = error.message;
      }
      renderScan();
    }),
  );
}

function advance() {
  const next = trays[current].boxes.find((b) => !b.confirmed);
  if (next) return select(next);
  const other = trays.findIndex((t) => t?.boxes.some((b) => !b.confirmed));
  if (other >= 0) return openTray(other);
  select(selected);
}

function assign(ticket) {
  selected.ticket = { name: ticket.name, price: ticket.price };
  selected.confirmed = true;
  scanDirty = true;
  advance();
}

function slotStatus(tray) {
  if (tray.state === "working") return "Separating…";
  if (tray.state === "failed") return h("span", { class: "error" }, tray.error);
  if (tray.state === "ready" && !tray.boxes.length) return "Not separated";
  if (!tray.boxes.length) return "No tickets found";
  const named = tray.boxes.filter((b) => b.confirmed).length;
  return `${named} of ${tray.boxes.length} named`;
}

function renderSlots() {
  $("#slots").replaceChildren(
    ...trays.map((tray, i) => {
      const input = h("input", {
        type: "file",
        accept: "image/*",
        hidden: true,
        onchange: (e) => e.target.files[0] && setPhoto(i, e.target.files[0]),
      });
      const busy = tray?.state === "working";
      return h("div", {
        class: `slot${tray && i === current ? " current" : ""}`,
        ondragover: (e) => e.preventDefault(),
        ondrop: (e) => {
          e.preventDefault();
          if (!busy && e.dataTransfer.files[0]) setPhoto(i, e.dataTransfer.files[0]);
        },
      },
        h("h2", {}, `Tray ${i + 1}`),
        h("button", {
          type: "button",
          class: "pick",
          "aria-label": tray ? `Open tray ${i + 1}` : `Add a photo of tray ${i + 1}`,
          onclick: () => (tray ? openTray(i) : input.click()),
        }, tray ? h("img", { src: tray.url, alt: "" }) : "Add photo"),
        tray && h("div", { class: "foot" },
          h("span", {}, slotStatus(tray)),
          h("button", { type: "button", disabled: busy, onclick: () => input.click() }, "Replace"),
        ),
        input,
      );
    }),
  );
}

function renderPanel() {
  const panel = $("#panel");
  const tray = trays[current];
  if (!selected) {
    panel.replaceChildren(h("p", { class: "muted" }, tray.boxes.length
      ? "Select a game on the photo to name and count it."
      : "Separate the tickets with Claude, or use Add box to draw them yourself."));
    return;
  }
  const box = selected; // the count field can report a change after the selection moves on
  const status = boxStatus(selected);
  const area = bounds(selected.points);
  const crop = h("canvas", { width: area.w, height: area.h, role: "img", "aria-label": "Selected ticket" });
  const outline = selected.points;
  const drawCrop = () => {
    const ctx = crop.getContext("2d");
    ctx.beginPath();
    for (const [x, y] of outline) ctx.lineTo(x - area.x, y - area.y);
    ctx.clip();
    ctx.drawImage(editor.img, area.x, area.y, area.w, area.h, 0, 0, area.w, area.h);
  };
  if (editor.img.complete && editor.img.naturalWidth) drawCrop();
  else editor.img.addEventListener("load", () => crop.isConnected && drawCrop(), { once: true });

  const names = h("ul", { class: "names" });
  const matches = () => tickets.filter((t) => t.name.trim() &&
    `${t.name} ${formatPrice(t.price)}`.toLowerCase().includes(search.toLowerCase().trim()));
  const fill = () => {
    const found = matches();
    names.replaceChildren(...found.map((t) => h("li", {}, h("button", {
      type: "button",
      "aria-pressed": String(Boolean(selected.ticket && ticketKey(selected.ticket) === ticketKey(t))),
      onclick: () => assign(t),
    }, h("span", {}, t.name), h("span", {}, formatPrice(t.price))))));
    names.hidden = !found.length;
  };
  fill();

  panel.replaceChildren(
    h("h2", {}, `Game ${tray.boxes.indexOf(selected) + 1} of ${tray.boxes.length}`),
    crop,
    h("p", { class: "choice" }, selected.ticket
      ? `${selected.ticket.name} ${formatPrice(selected.ticket.price)}`
      : "No name yet"),
    selected.printed ? h("p", { class: "muted" }, `Printed on ticket: ${selected.printed}`) : "",
    h("div", { class: "count" },
      h("label", { for: "count" }, "Tickets in this fan"),
      h("button", { type: "button", "aria-label": "One fewer", disabled: selected.count <= 1, onclick: () => setCount(selected, selected.count - 1) }, "−"),
      h("input", { id: "count", type: "number", min: 1, inputmode: "numeric", value: selected.count, onchange: (e) => setCount(box, e.target.value) }),
      h("button", { type: "button", "aria-label": "One more", onclick: () => setCount(selected, selected.count + 1) }, "+"),
    ),
    selected.marks.length ? h("p", { class: "muted" }, `Claude counted ${selected.marks.length}, numbered on the photo.`) : "",
    h("div", { class: "actions" },
      status === "suggested" && h("button", { type: "button", class: "primary", onclick: () => assign(selected.ticket) }, "Confirm name"),
      status === "named" && h("button", {
        type: "button",
        onclick: () => {
          selected.ticket = null;
          selected.confirmed = false;
          scanDirty = true;
          renderScan();
        },
      }, "Clear name"),
      h("button", {
        type: "button",
        onclick: () => {
          const at = tray.boxes.indexOf(selected);
          tray.boxes = tray.boxes.filter((b) => b !== selected);
          scanDirty = true;
          select(tray.boxes[at] ?? tray.boxes.at(-1) ?? null);
        },
      }, "Remove box"),
    ),
    ...(tickets.length
      ? [
          h("input", {
            type: "search",
            value: search,
            placeholder: "Search ticket names",
            "aria-label": "Search ticket names",
            oninput: (e) => {
              search = e.target.value;
              fill();
            },
            onkeydown: (e) => {
              if (e.key !== "Enter" || !search.trim()) return;
              const [first] = matches();
              if (!first) return;
              assign(first);
              $("#panel input[type=search]")?.focus();
            },
          }),
          names,
        ]
      : [h("p", {}, "The ticket list is empty. ", h("a", { href: "#tickets" }, "Add ticket names"), " to name this one.")]),
  );
}

function renderScan() {
  renderSlots();
  const photos = trays.filter(Boolean);
  const pending = photos.filter((t) => t.state !== "working" && !t.boxes.length);
  const working = photos.some((t) => t.state === "working");
  $("#separate").disabled = working || !pending.length;
  $("#separate").textContent = working ? "Separating…" : "Separate tickets";
  $("#separate-hint").textContent = working
    ? "Claude is finding the tickets. This can take a minute."
    : !photos.length ? "Add a photo of each tray to begin." : "";

  const tray = trays[current];
  $("#workbench").hidden = !tray;
  $("#savebar").hidden = $("#totals").hidden = !allBoxes().length;
  if (!tray) return;
  $("#tray-title").textContent = `Tray ${current + 1}`;
  $("#accept").hidden = !tray.boxes.some((b) => boxStatus(b) === "suggested");
  $("#turn").hidden = tray.boxes.length > 0;
  $("#turn").disabled = tray.state === "working";
  $("#add-box").disabled = tray.state === "working";
  $("#add-box").setAttribute("aria-pressed", String(adding));
  editor.setAdding(adding);
  editor.show(tray, tray.boxes, selected);
  renderPanel();
  const entries = allBoxes().map(toEntry);
  $("#totals-table").replaceChildren(totalsTable(gameTotals(savedList(), entries)));
  $("#progress").textContent =
    `${entries.filter((e) => e.confirmed).length} of ${entries.length} games named, ${plural(sumOf(entries, "count"), "ticket")} scanned`;
}

$("#separate").addEventListener("click", () =>
  separate([0, 1, 2].filter((i) => trays[i] && !trays[i].boxes.length && trays[i].state !== "working")));
$("#turn").addEventListener("click", turnPhoto);
$("#add-box").addEventListener("click", () => {
  adding = !adding;
  renderScan();
});
$("#accept").addEventListener("click", () => {
  for (const box of trays[current].boxes) if (box.ticket) box.confirmed = true;
  scanDirty = true;
  advance();
});

$("#save-scan").addEventListener("click", (e) => {
  const boxes = allBoxes();
  const open = boxes.filter((b) => !b.confirmed).length;
  if (trays.some((t) => t?.state === "working")) return notify("Wait for Claude to finish before saving.", true);
  if (open && !confirm(`${plural(open, "game")} still need${open === 1 ? "s" : ""} a confirmed name. Save anyway?`)) return;
  save(e.currentTarget, "Save scan", async () => {
    const now = new Date();
    const id = now.toISOString().replace(/[:.]/g, "-");
    const dir = `data/scans/${id}`;
    const images = {};
    const saved = [];
    // Snapshot first, so edits made while the upload runs don't end up half in the file.
    trays.forEach((tray, i) => {
      if (!tray) return;
      saved.push({
        tray: i + 1,
        image: `tray-${i + 1}.jpg`,
        width: tray.width,
        height: tray.height,
        games: tray.boxes.map((b, n) => ({ position: n + 1, ...toEntry(b) })),
      });
    });
    const scan = {
      id,
      savedAt: now.toISOString(),
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      model: MODEL,
      totals: gameTotals(savedList(), saved.flatMap((t) => t.games)),
      trays: saved,
    };
    const summary = { id, savedAt: scan.savedAt, trays: saved.length, games: boxes.length, named: boxes.length - open, scanned: sumOf(boxes, "count"), total: sumOf(scan.totals, "total") };
    scanDirty = false;
    try {
      const photos = [...trays];
      for (const { tray, image } of saved) images[`${dir}/${image}`] = await blobToBase64(photos[tray - 1].blob);
      await store.commit(
        `Save scan ${scan.savedAt}`,
        async (readJson) => {
          const index = (await readJson(INDEX_PATH)) ?? { scans: [] };
          return {
            [`${dir}/scan.json`]: JSON.stringify(scan, null, 2) + "\n",
            [INDEX_PATH]: JSON.stringify({ scans: [summary, ...index.scans] }, null, 2) + "\n",
          };
        },
        images,
      );
    } catch (error) {
      scanDirty = true;
      throw error;
    }
    notify(`Scan saved ${formatTime(scan.savedAt)}. Find it under History.`);
  });
});

/* ---------- History ---------- */

const formatTime = (iso) => new Date(iso).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
let detailUrls = [];
let historyRequest = 0;

function clearDetail() {
  historyRequest++;
  detailUrls.forEach((u) => URL.revokeObjectURL(u));
  detailUrls = [];
  $("#history-detail").replaceChildren();
}

async function loadHistory() {
  clearDetail();
  const request = historyRequest;
  const list = $("#history-list");
  list.replaceChildren(h("p", { class: "muted" }, "Loading…"));
  try {
    const scans = (await store.readJson(INDEX_PATH))?.scans ?? [];
    if (request !== historyRequest) return;
    list.replaceChildren(...(scans.length
      ? scans.map((scan) => h("button", {
          type: "button",
          "aria-pressed": "false",
          onclick: (e) => {
            for (const b of list.children) b.setAttribute("aria-pressed", String(b === e.currentTarget));
            openScan(scan);
          },
        },
          h("strong", {}, formatTime(scan.savedAt)),
          h("span", {}, `${plural(scan.trays, "tray")}, ${scan.named} of ${scan.games} games named, ${scan.scanned} scanned, ${scan.total} in total`)))
      : [h("p", { class: "muted" }, "No scans saved yet.")]));
  } catch (error) {
    if (request === historyRequest) list.replaceChildren(h("p", {}, error.message));
  }
}

async function openScan({ id }) {
  clearDetail();
  const request = historyRequest;
  const detail = $("#history-detail");
  detail.replaceChildren(h("p", { class: "muted" }, "Loading…"));
  const missing = "This scan isn't on the published page yet. Wait a minute, or add a GitHub token in Settings to see it now.";
  try {
    const dir = `data/scans/${id}`;
    const scan = await store.readJson(`${dir}/scan.json`);
    if (!scan) throw new Error(missing);
    const photos = await Promise.all(scan.trays.map(async (tray) => {
      const res = await store.readFile(`${dir}/${tray.image}`);
      if (!res) throw new Error(missing);
      return res.blob();
    }));
    if (request !== historyRequest) return;
    detail.replaceChildren(h("div", { class: "totals-block" },
      h("h2", {}, "Tickets per game"), totalsTable(scan.totals)));
    scan.trays.forEach((tray, i) => {
      const url = URL.createObjectURL(photos[i]);
      detailUrls.push(url);
      const stage = h("div");
      detail.append(h("div", { class: "saved-tray" },
        h("h2", {}, `Tray ${tray.tray}`),
        h("div", {}, stage),
        h("table", { class: "report" },
          h("thead", {}, h("tr", {}, h("th", {}, "#"), h("th", {}, "Game"), h("th", {}, "Price"), h("th", {}, "Tickets"))),
          h("tbody", {}, tray.games.map((t) => h("tr", {},
            h("td", {}, String(t.position)),
            h("td", {}, t.name ? `${t.name}${t.confirmed ? "" : " (not confirmed)"}` : "No name"),
            h("td", {}, formatPrice(t.price)),
            h("td", {}, String(t.count))))),
        ),
      ));
      createEditor(stage).show(
        { url, width: tray.width, height: tray.height },
        tray.games.map((t) => ({ points: t.corners, ticket: t.name && { name: t.name }, confirmed: t.confirmed, marks: t.marks })),
      );
    });
  } catch (error) {
    if (request === historyRequest) detail.replaceChildren(h("p", {}, error.message));
  }
}

/* ---------- Start ---------- */

renderPasteCount();
renderTickets();
showPage();
await loadTickets();
if (!$("#scan").hidden) renderScan();

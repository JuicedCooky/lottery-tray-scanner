import {
  Anthropic,
  APIConnectionError,
  APIError,
  AuthenticationError,
  RateLimitError,
} from "../vendor/anthropic.js";
import { boxesFromDetection } from "./boxes.js";
import { blobToBase64 } from "./image.js";

export const MODEL = "claude-opus-5-6";

const CORNER = {
  type: "object",
  additionalProperties: false,
  required: ["x", "y"],
  properties: { x: { type: "integer" }, y: { type: "integer" } },
};

const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["tickets"],
  properties: {
    tickets: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["column", "printed_text", "copies", "top_left", "top_right", "bottom_right", "bottom_left", "list_number"],
        properties: {
          column: { type: "integer", description: "Column in the tray, counted from 1 at the left" },
          printed_text: { type: "string", description: "Game name and price as printed on the ticket" },
          copies: { type: "integer", description: "Copies of this game visible in the fan, including the front one" },
          top_left: CORNER,
          top_right: CORNER,
          bottom_right: CORNER,
          bottom_left: CORNER,
          list_number: {
            anyOf: [{ type: "integer" }, { type: "null" }],
            description: "Number of the matching ticket in the list, or null",
          },
        },
      },
    },
  },
};

function buildPrompt(photo, tickets) {
  const list = tickets.length
    ? `Match each ticket to this numbered list and put its number in list_number. Use the printed name first and the price to tell similar names apart. Use null when the ticket isn't on the list or you can't read enough to be sure.

<ticket_list>
${tickets.map((t, i) => `${i + 1}. ${t.name}${t.price === null ? "" : ` ($${t.price})`}`).join("\n")}
</ticket_list>`
    : "No ticket list is available, so set list_number to null for every ticket.";
  return `This photo shows a store's display tray of lottery scratch tickets, usually seen at an angle. The image is ${photo.width} pixels wide and ${photo.height} pixels high.

How the tray is laid out:
- Tickets sit in side-by-side columns running from the back of the tray (top of the photo) to the front (bottom).
- Each game is a fan of several copies. The front copy is fully visible, and only the top strip of each copy behind it shows, so the same title or prize amount repeats up the column.
- One column often holds more than one game: behind the last strip of the front game, the strips of a different game begin. Some games show only as strips.

Report each game in each column once. The whole fan is one entry, covering the front copy and all of its own strips. Start a new entry where the artwork or title changes to a different game. If the same game fills two columns, report it once per column.

Outline each entry with four corners in absolute pixel coordinates, origin at the top left of the image. The corners must follow the ticket's own slanted edges, so the outline is a tilted four-sided shape, not an upright rectangle, and it should not cover the neighbouring column. top_left and top_right are at the back edge of the fan, bottom_left and bottom_right at the front edge. For tickets cut off by the photo, stop at the photo's edge.

Report only the main tray, the one that fills most of the photo. Its raised frame marks where it ends; ignore tickets in other trays beyond the frame, and ignore empty slots, signs and watermarks. Include games in the main tray that are partly cut off or hidden.

In copies, count the tickets you can see in the fan: the front copy plus one for each strip behind it. Count edge by edge from front to back, and use something that repeats once per ticket, such as the title, the price circle or the top edge, to check the count. A prize amount can appear more than once on a single ticket. Include strips that are only partly visible, and don't guess at copies you can't see.

In printed_text, give the game's name as printed, joining words split across lines, then the ticket price if you can see it. The ticket price is the small amount, often in a circle near a top corner. Large amounts such as $500,000 are prizes: they can be part of a game's name but are never its price.

${list}`;
}

function explain(error) {
  if (error instanceof AuthenticationError) return "Claude rejected the API key. Check it in Settings.";
  if (error instanceof RateLimitError) return "Claude's rate limit was reached. Wait a minute and try again.";
  if (error instanceof APIConnectionError) return "Couldn't reach Claude. Check the connection and try again.";
  if (error instanceof APIError) return `Claude returned an error: ${error.message}`;
  return error.message;
}

export async function separateTickets(photo, tickets, apiKey) {
  try {
    // The key belongs to the person using the page and never leaves their browser except to Anthropic.
    const client = new Anthropic({ apiKey, dangerouslyAllowBrowser: true });
    const message = await client.beta.messages
      .stream({
        model: MODEL,
        max_tokens: 64000,
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        thinking: { type: "adaptive" },
        output_config: { effort: "medium", format: { type: "json_schema", schema: SCHEMA } },
        messages: [
          {
            role: "user",
            content: [
              {
                type: "image",
                source: { type: "base64", media_type: "image/jpeg", data: await blobToBase64(photo.blob) },
                // A silent resize would shift every box.
                transformations: { oversized_image: "error" },
              },
              { type: "text", text: buildPrompt(photo, tickets) },
            ],
          },
        ],
      })
      .finalMessage();
    if (message.stop_reason !== "end_turn") {
      throw new Error(`Claude stopped before finishing (${message.stop_reason}). Try again.`);
    }
    const text = message.content.filter((b) => b.type === "text").map((b) => b.text).join("");
    let found;
    try {
      found = JSON.parse(text);
    } catch {
      throw new Error("Claude's answer couldn't be read. Try again.");
    }
    return boxesFromDetection(found, tickets, photo.width, photo.height);
  } catch (error) {
    throw new Error(explain(error), { cause: error });
  }
}

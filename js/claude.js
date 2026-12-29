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

const POINT = {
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
          copies: { type: "array", items: POINT, description: "One point per ticket in the fan, from back to front" },
          top_left: POINT,
          top_right: POINT,
          bottom_right: POINT,
          bottom_left: POINT,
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
- Tickets sit in side-by-side columns, usually four, running from the top of the photo to the bottom. The columns can lean or spread because of the camera angle, and the outer ones may be cut off by the photo.
- Each game is a fan of overlapping copies. The front copy, at the bottom of the fan, shows the most. Each copy above it shows only a strip along its top edge, with the price circle in the corner and part of the prize or title.
- Strips are uneven. A copy in the middle of a fan can show much more than its neighbours, such as its whole title. It is still one ticket of the same fan, not a new game.
- One column usually holds several games, one above the other. A game can also be a single ticket, and its lower part can be covered by the next game's fan.
- The tray has a clear cover, so glare can wash out some tickets and a sharp shadow line can cross them. Neither is a ticket edge, and washed-out tickets still count.
- If the tickets are upside down in the photo, the same layout applies turned around.

Report each game in each column once. The whole fan is one entry, covering the front copy and all of its own strips. Start a new entry where the artwork or title changes to a different game. If the same game fills two columns, report it once per column.

Outline each entry with four corners in absolute pixel coordinates, origin at the top left of the image. The corners must follow the ticket's own slanted edges, so the outline is a tilted four-sided shape, not an upright rectangle, and it should not cover the neighbouring column. top_left and top_right are at the top edge of the fan, bottom_left and bottom_right at its lowest visible edge. For tickets cut off by the photo, stop at the photo's edge.

Report only the main tray, the one that fills most of the photo. Its raised frame marks where it ends; ignore tickets in other trays beyond the frame, and ignore empty slots, signs and watermarks. Include games in the main tray that are partly cut off or hidden.

In copies, give one point for every ticket in the fan, from the top strip down to the front copy. Put the point at the centre of that ticket's price circle, which is printed once per ticket near a top corner. If the circle is hidden or cut off, use the middle of that ticket's visible strip. Go down the column edge by edge, and check that no strip was skipped and no ticket has two points: a prize amount or title can appear more than once on a single ticket. Include strips that are only partly visible, but don't add tickets you can't see.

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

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
        required: ["printed_text", "x1", "y1", "x2", "y2", "list_number"],
        properties: {
          printed_text: { type: "string", description: "Game name and price as printed on the ticket" },
          x1: { type: "integer", description: "Left edge in pixels" },
          y1: { type: "integer", description: "Top edge in pixels" },
          x2: { type: "integer", description: "Right edge in pixels" },
          y2: { type: "integer", description: "Bottom edge in pixels" },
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
  return `This photo shows one display tray of lottery scratch tickets. The image is ${photo.width} pixels wide and ${photo.height} pixels high.

Find every ticket slot that holds a ticket and give one tight bounding box per slot, in absolute pixel coordinates with the origin at the top left. Neighbouring tickets get separate boxes even when they touch or show the same game. A stack or strip of tickets in one slot is one box. Include tickets that are partly hidden. Skip empty slots, price tags, signs and anything outside the tray.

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

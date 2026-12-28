# Lottery Tray Scanner

A GitHub Pages site for recording what is in three trays of lottery scratch tickets.

1. **Tickets**: paste a column of ticket names from Excel and save it. The list is stored in `data/tickets.json` and used by the whole site.
2. **Scan**: add a photo of each tray. Claude outlines each game (a fan of overlapping copies counts once) and suggests a name from the list, and counts the copies it can see. Confirm or change each name, and correct counts and drag corners where needed. A table totals the tickets of each game across all trays.
3. **Save scan**: commits the photos and names to `data/scans/<UTC time>/`.
4. **History**: browse saved scans.

## Setup

1. In the repository, open Settings > Pages and deploy from the `main` branch, `/ (root)` folder.
2. Open the site, choose Settings and enter:
   - **Claude API key**, from <https://platform.claude.com>. Each tray photo is one request, billed to that key.
   - **GitHub token**: a fine-grained token limited to this repository, with **Contents: Read and write**.

Keys are kept in the browser, never in the repository. They last until the tab closes unless "Remember the keys on this device" is ticked. Remembered keys can be read by any other page on the same `<owner>.github.io` address.

In a public repository, saved photos and ticket lists are public too.

## Taking photos

Counts only include tickets the camera can see: a copy completely hidden behind another is missed. Fan the tickets so each top edge shows.

Photograph one tray at a time, close enough that the titles on the back tickets are readable. An angle is fine. Tickets in neighbouring trays beyond the frame are ignored.

## Pasting prices

A price can be in the same cell (`Crossword $3`), in the next column, or on its own row. A price row applies to the ticket above it, unless the column starts with a price, in which case each price is a heading for the tickets below it. Amounts over $100 are treated as part of the name.

## Saved format

`scan.json` lists each tray's games column by column, back to front, with `name`, `price`, `count` (copies in the fan), `confirmed`, `printedText`, `column` (null for boxes drawn by hand) and the four `corners` as `[x, y]` pixels of the saved photo, clockwise from the top left. `confirmed: false` means the name is only Claude's suggestion.

## Development

There is no build step. `npm start` serves the site at <http://localhost:8000>; `npm test` runs the tests. `vendor/anthropic.js` is the official Anthropic SDK bundled for the browser; after `npm install`, `npm run vendor` rebuilds it.

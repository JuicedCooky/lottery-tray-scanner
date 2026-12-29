# Lottery Tray Scanner

A GitHub Pages site for recording what is in three trays of lottery scratch tickets.

1. **Tickets**: paste ticket names and the number of tickets from Excel, then save. The list is stored in `data/tickets.json` and used by the whole site.
2. **Scan**: add a photo of each tray. Claude outlines each game (a fan of overlapping copies counts once) and suggests a name from the list, and counts the copies it can see. Confirm or change each name, and correct counts and drag corners where needed. A table adds the scanned tickets to the pasted numbers.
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

Photos are taken from behind the counter, so the site turns them the right way up. If yours come out upside down, use **Turn photo**; the choice is remembered for new photos.

Every ticket Claude counts is marked on the photo, and numbered on the selected game. Glare on the tray cover is the most likely cause of a miss, so avoid bright reflections, and keep all four columns fully in the photo.

Counts only include tickets the camera can see: a copy completely hidden behind another is missed. Fan the tickets so each top edge shows.

Photograph one tray at a time, close enough that the titles on the back tickets are readable. An angle is fine. Tickets in neighbouring trays beyond the frame are ignored.

## Pasting tickets

Paste the ticket names with the number of tickets you have. The number can be in the next column, on its own row under the name, or in the same cell (`Crossword, 12`, `Crossword x12`). `Crossword 12` also works when every row ends in a number; a lone `Lucky 7` stays a name. Rows for the same game are added together, and "Add to list" replaces the number of a game already on the list.

A plain number is never treated as a price. Prices are optional and must be written as money (`$3` or `3.00`); they help tell games with similar names apart.

## Totals

Total = pasted number + tickets scanned in all three trays. Saving a scan records the totals in the scan but doesn't change the pasted numbers, so scanning the same trays again doesn't count them twice. Paste new numbers when your stock changes.

## Saved format

`scan.json` holds the `totals` per game (`pasted`, `scanned`, `total`) and lists each tray's games column by column, back to front, with `name`, `price`, `count` (tickets in the fan), `marks` (where Claude saw each one), `confirmed`, `printedText`, `column` (null for boxes drawn by hand) and the four `corners` as `[x, y]` pixels of the saved photo, clockwise from the top left. `confirmed: false` means the name is only Claude's suggestion.

## Development

There is no build step. `npm start` serves the site at <http://localhost:8000>; `npm test` runs the tests. `vendor/anthropic.js` is the official Anthropic SDK bundled for the browser; after `npm install`, `npm run vendor` rebuilds it.

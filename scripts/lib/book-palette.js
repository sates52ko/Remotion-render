"use strict";
/**
 * book-palette.js - the palette a book's thumbnail is drawn in.
 *
 * book.json.palette ({paper, ink, red, gold, captionHighlight?}) is the book's own choice. A cinema book that never got
 * one (palette null / absent) still has a BookVisualDNA (book.json visualDna.palette: bg / surface / ink / accent /
 * accent2 ...), which is allocated to be unique on the channel, so the thumbnail reads that before the shared default
 * (Melies 1D: a null palette used to render every such Vox thumbnail in the channel-default grey/red).
 *   paper <- bg (the ground), ink <- ink, red <- accent, gold <- accent2 (else accent)
 */
const HEX = /^#[0-9a-f]{3}([0-9a-f]{3})?$/i;
const isHex = (v) => typeof v === "string" && HEX.test(v.trim());

/** the palette in the thumbnail's own shape, or null when the book has neither a palette nor a DNA palette */
function bookPalette(book) {
  const p = book && book.palette;
  if (p && isHex(p.paper) && isHex(p.ink)) return p;
  const d = book && book.visualDna && book.visualDna.palette;
  if (!d) return null;
  const paper = d.bg || d.paper || d.surface;
  const accent = d.accent || d.red;
  if (!isHex(paper) || !isHex(d.ink) || !isHex(accent)) return null;
  return { paper, ink: d.ink, red: accent, gold: isHex(d.accent2) ? d.accent2 : accent };
}

/** the display font family of the book's DNA ("Bebas Neue"), or null */
function dnaDisplayFont(book) {
  const f = book && book.visualDna && book.visualDna.fonts && book.visualDna.fonts.display;
  return typeof f === "string" && f.trim() ? f.trim() : null;
}

module.exports = { bookPalette, dnaDisplayFont };

// The score card's red envelope, as pixels.
//
// The card is drawn in rects and never emoji (src/game/scorecard.ts), so its
// one piece of Lunar New Year is too. One character per pixel; `.` is paper.
// Static and tiny, so the drawing imports it directly rather than waiting on
// the costume's chunk. An upright red envelope with a gold rim and a gold
// round seal on the flap. No lettering: a character drawn this small would be
// a wrong one.

export const ENVELOPE_PIXELS = [
  "gggggggggg",
  "grrrrrrrrg",
  "gdrrrrrrdg",
  "grddrrddrg",
  "grrrddrrrg",
  "grrrggrrrg",
  "grrgyygrrg",
  "grrgyygrrg",
  "grrrggrrrg",
  "grrrrrrrrg",
  "grrrrrrrrg",
  "grrrrrrrrg",
  "grrrrrrrrg",
  "gggggggggg",
];

export const ENVELOPE_COLORS: Record<string, string> = {
  r: "#c8102e",
  d: "#8e0c1f",
  g: "#d9a521",
  y: "#ffd966",
};

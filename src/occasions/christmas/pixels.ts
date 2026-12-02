// The score card's Christmas tree, as pixels.
//
// The card is drawn in rects and never emoji (src/game/scorecard.ts), so its
// one piece of Christmas is too. One character per pixel; `.` is paper.
// Static and tiny, so the drawing imports it directly rather than waiting on
// the costume's chunk. The ceramic tree off the counter: a gold star on top,
// tiers of green with coloured pegs, a brown trunk.

export const TREE_PIXELS = [
  ".....s.....",
  "....sss....",
  ".....g.....",
  "....ggg....",
  "...grggg...",
  "....ggg....",
  "...gggbg...",
  "..ggggggg..",
  "...gygggg..",
  "..gggggrgg.",
  ".gggggggggg",
  "....ttt....",
  "....ttt....",
];

export const TREE_COLORS: Record<string, string> = {
  s: "#e8b230",
  g: "#2f6b3e",
  r: "#c8283a",
  b: "#3a6ec0",
  y: "#f2c84b",
  t: "#7a4a24",
};

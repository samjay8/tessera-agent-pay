// Tokens copied from docs/DESIGN.md. Red is for refusals only.
export const C = {
  ground: "#EEECF4",
  ink: "#14121F",
  violet: "#6D4AFF",
  lilac: "#B9A9FF",
  empty: "#DEDAE8",
  refused: "#B42318",
  refusedText: "#8E2A1F",
  body: "#3D3A4E",
} as const;

export const FPS = 30;
export const W = 1920;
export const H = 1080;
export const DURATION = 60 * FPS;
export const sec = (s: number) => Math.round(s * FPS);

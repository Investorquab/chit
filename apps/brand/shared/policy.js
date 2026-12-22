// Fernwick's signing policy: the most it lets anyone on its team sign for. Public on
// purpose. The server enforces it (server/brand.js), and the action bridge shares it.

export const POLICY = Object.freeze({
  action: "sponsor.offer",
  maxAmountUsd: 1000,
  formats: Object.freeze(["integration", "short", "dedicated"]),
  creators: Object.freeze(["lenatechreviews"]),
  maxDays: 7,
  uses: 1,
});

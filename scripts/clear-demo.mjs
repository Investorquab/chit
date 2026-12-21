// Clear Lena's live inbox before judging: her saved offers, refused offers, the offer
// counter and the chits' use counts. Nothing else is touched (the brand's and the
// agency's signing keys are in their own storage).
//
//   KV_REST_API_URL=… KV_REST_API_TOKEN=… node scripts/clear-demo.mjs          # counts only
//   KV_REST_API_URL=… KV_REST_API_TOKEN=… node scripts/clear-demo.mjs --yes    # clears
//
// The two values are Lena's Upstash REST URL and token (Vercel project sponsordesk,
// Settings, Environment Variables). The token is never printed.

const HANDLE = "lenatechreviews";
const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
if (!url || !token) {
  console.error("Set KV_REST_API_URL and KV_REST_API_TOKEN for Lena's storage.");
  process.exit(1);
}

async function run(commands) {
  const response = await fetch(`${url}/pipeline`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify(commands),
  });
  if (!response.ok) throw new Error(`storage answered ${response.status}`);
  return (await response.json()).map((item) => {
    if (item.error) throw new Error(item.error);
    return item.result;
  });
}

async function useKeys() {
  const keys = [];
  let cursor = "0";
  do {
    const [[next, found]] = await run([["SCAN", cursor, "MATCH", "uses:*", "COUNT", 500]]);
    keys.push(...found);
    cursor = next;
  } while (cursor !== "0");
  return keys;
}

const lists = [`offers:${HANDLE}`, `refusals:${HANDLE}`, `offer-number:${HANDLE}`];
const [offers, refusals, number] = await run([["LLEN", lists[0]], ["LLEN", lists[1]], ["GET", lists[2]]]);
const uses = await useKeys();
console.log(`Lena's storage: ${offers} offers, ${refusals} refusals, last offer number ${number ?? "none"}, ${uses.length} use counts.`);

if (!process.argv.includes("--yes")) {
  console.log("Nothing changed. Run again with --yes to clear these.");
  process.exit(0);
}
const removed = await run([["DEL", ...lists, ...uses]]);
console.log(`Cleared ${removed[0]} keys. The next offer is SD-0001.`);

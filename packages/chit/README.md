# agent-chit

Signed, limited, expiring permissions that travel with an AI agent from one site to the
next, and get narrower at every hop. The site that receives one checks it in its own
code before it acts.

A chit says who allowed what, how far and until when: "Fernwick Audio lets its agent
offer Lena up to $800 for one integrated video, once, until 28 December." An agency in
the middle can pass on a narrower copy, signed with its own key, never a wider one.

- WebCrypto only, no dependencies; runs in browsers, Node 22+ and edge functions.
- ES256 (P-256) and EdDSA (Ed25519).
- Each issuer publishes its public keys at `/.well-known/chit-keys.json` on its own
  origin, so a chit is tied to a domain, not to an account anywhere.
- Live demo across three sites: https://sponsordesk-eight.vercel.app/judges
- Inspect any chit in your browser: https://sponsordesk-eight.vercel.app/inspect
- The format is specified in [docs/CHIT.md](https://github.com/Investorquab/chit/blob/main/docs/CHIT.md).

## Example

```js
import { generateSigningKey, issue, narrow, verify, createGuard, wellKnownKeyResolver } from "agent-chit";

// The brand signs a chit for its agent.
const chit = await issue({
  key: brandKey,                      // generateSigningKey(), public half published
  iss: "https://brand.example",
  aud: ["https://agency.example", "https://creator.example"],
  can: [{ do: "sponsor.offer", max: { amountUsd: 800 }, in: { format: ["integration", "short"] }, uses: 1 }],
  exp: new Date(Date.now() + 7 * 864e5),
});

// An agency passes on a narrower copy.
const copy = await narrow(chit, {
  key: agencyKey,
  iss: "https://agency.example",
  aud: ["https://creator.example"],
  can: [{ do: "sponsor.offer", max: { amountUsd: 600 }, in: { format: ["integration"] }, uses: 1 }],
  exp: new Date(Date.now() + 2 * 864e5),
});

// The receiving site guards its action: verify, count the use, then act.
const guard = createGuard({ origin: "https://creator.example", resolveKey: wellKnownKeyResolver() });
const outcome = await guard.run(copy, { do: "sponsor.offer", args: { amountUsd: 550, format: "integration" } },
  async () => ({ ok: true, offerId: "SD-0001" }));
// outcome.ok, outcome.reason, outcome.failed, outcome.checks: one row per check below.
```

`examples/quickstart.mjs` is this example with local keys, and the tests run it.

## What `verify` checks, in order

1. **format:** the chit decodes and has at most 8 links.
2. **signature:** each link is signed by a key its issuer publishes.
3. **chain:** each link names the previous issuer in its audience, ends no later, and
   allows no more. A wider link fails with what it widened, such as
   `link 2 allows more than the link before: amountUsd 2,000 is more than 800`.
4. **audience:** the last link names this site.
5. **time:** it has started and has not ended (60 seconds of clock skew).
6. **capability:** one capability covers this request's action and arguments.

`createGuard().run()` then counts uses per issuer, first-link id and action, through a
ledger you can back with any store (`reserve(key, limit)`, `release(key)`). A use is
given back when the action fails, unless it returns `{ ok: false, spendUse: true }`.

## API

| Export | What it does |
|---|---|
| `generateSigningKey({ alg })`, `importSigningKey()` | A key pair, `ES256` by default, or `EdDSA` |
| `keySetDocument(keys)`, `publicJwk()`, `keyId()` | The document to publish at `KEY_SET_PATH` |
| `issue(claims)` | A new chit |
| `narrow(chit, claims)` | Append a link; `verify` refuses it if it is wider |
| `decode(chit)` | Read the links without checking them |
| `verify(chit, { audience, request, resolveKey, now })` | `{ ok, reason, failed, checks, chit, cap }` |
| `inspect(chit, { resolveKey, audience?, request? })` | `verify`'s result plus every link in readable form; with no site or request, it checks what the chit itself names, at its own limits |
| `createGuard({ origin, resolveKey, ledger })` | `check()` and `run()` for a site action |
| `wellKnownKeyResolver({ allowLocal })` | Fetches key sets from public https origins only, at most 64 KB each, cached |
| `staticKeyResolver(documents)` | Key sets you already hold |
| `covers(parent, child)`, `widening(parent, child)`, `allows(cap, request)` | The capability rules |

## What a chit does not do

It is a bearer token within its audience, limits and uses: keep audiences narrow and
expiry short. It does not replace the person's confirmation before an irreversible
action; it limits what a confirmed action can do. See the full list in
[docs/CHIT.md](https://github.com/Investorquab/chit/blob/main/docs/CHIT.md).

## Licence

MIT.

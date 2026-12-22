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
import { generateSigningKey, issue, narrow, prove, holderClaim, createGuard, wellKnownKeyResolver } from "agent-chit";

// The brand signs a chit for its agent.
const chit = await issue({
  key: brandKey,                      // generateSigningKey(), public half published
  iss: "https://brand.example",
  aud: ["https://agency.example", "https://creator.example"],
  can: [{ do: "sponsor.offer", max: { amountUsd: 800 }, in: { format: ["integration", "short"] }, uses: 1 }],
  exp: new Date(Date.now() + 7 * 864e5),
});

// An agency passes on a narrower copy, bound to the key its agent holds: a copy of the
// chit is useless without that key.
const agentKey = await generateSigningKey();   // in a browser: non-extractable, kept in IndexedDB
const copy = await narrow(chit, {
  key: agencyKey,
  iss: "https://agency.example",
  aud: ["https://creator.example"],
  can: [{ do: "sponsor.offer", max: { amountUsd: 600 }, in: { format: ["integration"] }, uses: 1 }],
  exp: new Date(Date.now() + 2 * 864e5),
  cnf: await holderClaim(agentKey.publicJwk),
});

// The agent signs a proof for this exact request with its key.
const request = { do: "sponsor.offer", args: { amountUsd: 550, format: "integration" } };
const proof = await prove(copy, { key: agentKey, audience: "https://creator.example", request });

// The receiving site guards its action: verify, check the proof, count the use, then act.
const guard = createGuard({ origin: "https://creator.example", resolveKey: wellKnownKeyResolver(), requireHolder: true });
const outcome = await guard.run(copy, request, async () => ({ ok: true, offerId: "SD-0001" }), { proof });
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
6. **revocation:** with `checkRevoked`, no link's issuer lists it at
   `/.well-known/chit-revoked.json`. A list that cannot be read refuses the chit. Without
   `checkRevoked`, this check passes and says it was not asked.
7. **capability:** one capability covers this request's action and arguments.
8. **holder:** a chit bound to a holder key (`cnf`) comes with a proof from that key for
   this site, this chit and this request, at most five minutes old. With
   `requireHolder`, an unbound chit is refused, so a copied chit is never enough.

`createGuard().run()` takes each proof once, then counts uses per issuer, first-link id and action, through a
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
| `verify(chit, { audience, request, resolveKey, now, proof, requireHolder, checkRevoked })` | `{ ok, reason, failed, checks, chit, cap }` |
| `holderClaim(publicJwk)` | The `cnf` claim that binds a chit (in `issue` or `narrow`) to a holder key |
| `prove(chit, { key, audience, request })` | The holder's proof for one request |
| `CHECKS` | The eight checks, in order |
| `inspect(chit, { resolveKey, audience?, request? })` | `verify`'s result plus every link in readable form; with no site or request, it checks what the chit itself names, at its own limits |
| `createGuard({ origin, resolveKey, ledger, requireHolder, checkRevoked })` | `check()` and `run(chit, request, action, { proof })` for a site action |
| `wellKnownKeyResolver({ allowLocal })` | Fetches key sets from public https origins only, at most 64 KB each, cached |
| `staticKeyResolver(documents)` | Key sets you already hold |
| `wellKnownRevocationResolver({ cacheSeconds })` | Reads each issuer's `REVOCATION_PATH`; 404 means none revoked, an unreadable list refuses |
| `staticRevocationResolver(lists)`, `revocationDocument(entries)` | Revocations you already hold; the document to publish |
| `covers(parent, child)`, `widening(parent, child)`, `allows(cap, request)` | The capability rules |

## What a chit does not do

Without a holder binding it is a bearer token within its audience, limits and uses, so
bind chits wherever the holder can sign. It does not replace the person's confirmation before an irreversible
action; it limits what a confirmed action can do. See the full list in
[docs/CHIT.md](https://github.com/Investorquab/chit/blob/main/docs/CHIT.md).

## Licence

MIT.

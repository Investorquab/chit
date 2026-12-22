# Attack audit

21 December 2026. An audit of the three demo sites and the chit library, done by
attacking them: the local demo with `scripts/attack-local.mjs`, the live sites with
`scripts/live-check.mjs` and plain requests. Each finding says what was tried, what
happened and what changed. Updated 22 December 2026, when the first known limit, that a
chit was a bearer token, was fixed (6, below), and again when revocation was added.

## Fixed

### 1. Another site could spend a brand's chit

**Tried:** an attacker's own site signs a chit with the same `id` as Fernwick's real
chit, and sends an offer with it first.

**Happened:** Lena's server counted uses by chit id and action only. The attacker's offer
spent the use, and Fernwick's real chit was then refused as "used once already".

**Fixed:** uses are counted per issuer, chit id and action (`guard.js`, `useKey`). An id
is unique only within the site that signed it. Test: "another issuer cannot spend a
chit's uses by signing a chit with the same id".

### 2. One chit could find Lena's private minimum

**Tried:** with one chit, send offers at different amounts and watch which are refused
as below her minimum.

**Happened:** a below-minimum refusal gave the chit's use back, so the same chit could
be tried again, and a search by halves finds the number in about ten offers.

**Fixed:** a below-minimum offer now spends the use (`spendUse` in `guard.run`), so each
try costs a new chit from the brand. The refusal still never says the number. Tests:
"below the private minimum: refused without the number, and the use is spent", and
attack 2 in `scripts/attack-local.mjs`.

### 3. A chit could make a server fetch any address it named

**Tried:** a chit whose issuer is `http://localhost:…`, an IP address or an internal
name. Lena's and Hopwell's servers fetch each issuer's key set to check the signature.

**Happened:** the library allowed `http` for localhost names (for the local demo), and
fetched any `https` host, so a chit could make a server request its own machine or a
private address (only the fixed path `/.well-known/chit-keys.json`, and only to read a
key set).

**Fixed:** `wellKnownKeyResolver` now fetches only `https` addresses with a domain name,
never localhost, `*.localhost`, `.local`, `.internal` or an IP address, unless it is
told it runs locally (`allowLocal`, set only outside Vercel). It reads at most 64 KB,
stops reading a larger body, and keeps at most 200 key sets in its cache. Tests: "the
key resolver fetches only public https addresses…" and "…stops reading a key set larger
than its limit".

### 4. Pages could be framed

**Happened:** the pages sent no framing policy, so another site could load a page in a
frame and lay its own buttons over it.

**Fixed:** every page except the action bridge (which the runtime itself frames for
read-only actions) sends `Content-Security-Policy: frame-ancestors 'none'`, with
`X-Content-Type-Options: nosniff` and `Referrer-Policy: strict-origin-when-cross-origin`,
on Vercel (`vercel.json`) and in the local demo server, so the browser tests run with the
same headers. Writes never run in the frame: `send_offer` opens Lena's own window.

### 5. A link to Hopwell's page could carry a malformed chit

**Happened:** a hand-made `#chit=` link with a decodable chit missing its capabilities
stopped Hopwell's page with a script error.

**Fixed:** the page draws only a chit with the shape it reads, and otherwise shows the
"no chit yet" state.

### 6. A copied chit worked for whoever had the copy

**Happened:** a chit was a bearer token. A page, a log or a site that saw it could send
it to Lena's desk within its limits, and Lena could not tell the holder from a copier.

**Fixed:** chits are bound to a holder key (`cnf`, see [CHIT.md](CHIT.md)). Fernwick's
page and Hopwell's page each hold a non-extractable key in the browser; Fernwick binds
each chit to its page's key, and Hopwell binds its copy to its own. Each offer carries a
proof signed by that key for Lena's site, this chit and this exact offer, at most five
minutes old, taken once. Lena's window and server take only bound chits. A copy of a
bound chit that drops the binding is refused at the chain check. Attack 8 in
`scripts/attack-local.mjs` sends a copied chit five ways (the copier's own key, a proof
seen for another amount, no proof, an unbound chit, a replayed proof): all are refused at
holder, and the holder's own offer still goes through. Hopwell's page shows it live:
"Use Fernwick's own chit, copied" is refused at holder.

### 7. With a real model, the holder's own offers were refused at holder

**Happened:** run on the live sites with real models (one Anthropic, one OpenAI, through
the visitor's own key), the honest offers failed. First, the models signed the proof and
asked Lena's desk in the same step. The runtime gives each call in a step its own copy of
the private context, taken before any runs, so the proof never reached Lena: "no proof
came with it". Second, on Hopwell's page the proof was made over the chit the page
started with, not the copy `sign_copy` had just signed: "the proof was made for another
chit". The checks did their job; the demo's own flow broke.

**Fixed:** both assistants now call `prove_offer` on its own and ask Lena's desk only in
the next step, and retry once if Lena's site reports no proof. `prove_offer` signs the
chit in the assistant's own context, which is the one it sends
(`apps/agency/test/prove-offer.test.mjs`). Repeated with both models, three runs of each
scene: every honest offer saved, every $2,000 copy refused at chain.

## Tried and held

- **Unsigned or changed links:** `alg: "none"`, an unknown algorithm, a changed amount
  inside Fernwick's link (Hopwell's "forge" trick) and a key id that does not match are
  refused at the signature check.
- **Widening in the middle:** a higher amount, an added format, a later end date, more
  uses, an added audience: refused at the chain check, with what was widened.
- **A middle site without permission:** Hopwell passing on a chit that does not name it
  is refused at the chain check.
- **Skipping Lena's window:** a request straight to `/api/offers` gets every check again
  on her server, then the use count and her minimum. The window only shows the checks.
- **Replays:** the second offer with a one-use chit is refused on her server, also when
  two arrive at once (Upstash `INCR` is atomic).
- **Wrong types and sizes:** a body over 20,000 characters, a chit over 16 KB, a string
  for `amountUsd`, an unknown format: refused with 400 before any check.
- **Hopwell's signature on someone else's chit:** Hopwell's server signs a link onto a
  chit from any issuer, but the saved offer names the issuer that signed first. It adds
  no authority the first signer did not have.
- **Revoked chits:** after Fernwick revokes a chit, the chit and the copy Hopwell made
  from it before are refused at the revocation check on Lena's server, and Hopwell's own
  check reports it. A revoke for a chit signed in Fernwick's name by another key, or with
  a proof from a key other than the chit's holder key, is refused with 403 (attack 9).
- **Script injection:** every page builds its text with `textContent`; no page puts
  received text into HTML. Brand names, notes and reasons are shown as text.
- **Secrets on the live sites:** no key, token or minimum price is served. Signing keys
  live in each site's storage, Lena's minimums in an encrypted environment variable.
  The sites' server code can be read at its path, by design: it holds no secrets, and the
  repository is public.

## Known limits, not fixed

- **The holder key lives in the page.** It cannot be read out, but a script running on
  the holder's own page could ask it to sign. A proof is still good only for one site,
  chit and request, for five minutes, once.
- **Hopwell binds its copy to the key its page names.** A site that passes a chit on
  decides who holds the copy; that is what being in the audience allows.
- **Revocation depends on the issuer's site.** Lena's server reads Fernwick's list for
  every offer. While the list cannot be read, every Fernwick chit is refused rather than
  accepted unchecked: a site being down stops offers, it never lets a revoked chit through.
- **Any site can sign an offer for itself.** Lena's desk takes offers from any issuer that
  signs one, as on the open web. The brand name in an offer is the sender's claim; the
  inbox shows the signing site next to it, and that is what was checked.
- **No rate limits.** Anyone can fill the inbox (it keeps the last 200 offers and 50
  refusals) or ask Fernwick to sign chits (within its $1,000 policy). A real desk would
  add rate limits, for example with Vercel's firewall, and Lena's own sign-in.
- **The demo is open on purpose.** Anyone plays Fernwick's manager, and Lena's inbox is
  public. Both are labelled on the pages.
- **Keys in storage.** Each signing key is stored in the site's Upstash database, so
  whoever holds that database's token could sign. A real brand would use a key service.
- **Slow signers.** A chit of up to 8 links from slow sites can hold a check for up to
  5 seconds a link. Key sets are cached for 5 minutes.

<p align="center">
  <img src="design/logo.svg" width="56" height="56" alt="">
</p>

<h1 align="center">Chit</h1>

<p align="center">
  <b>A signed limit that travels with your AI agent from one agentic site to the next.<br>
  Every hop can only make it smaller, and the site that acts checks it in its own code.</b>
</p>

<p align="center">
  <a href="https://sponsordesk-eight.vercel.app/judges"><b>Try the demo</b></a> ·
  <a href="https://sponsordesk-eight.vercel.app/inspect">Inspect a chit</a> ·
  <a href="https://www.npmjs.com/package/agent-chit">npm</a> ·
  <a href="docs/CHIT.md">The format</a> ·
  <a href="docs/AUDIT.md">Attack audit</a>
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/agent-chit"><img alt="npm" src="https://img.shields.io/npm/v/agent-chit?color=FF4F00&label=agent-chit"></a>
  <img alt="Conformance" src="https://img.shields.io/badge/conformance-PASS%20×%203%20sites-0B7A43">
  <img alt="Tests" src="https://img.shields.io/badge/tests-143%20passing-0B7A43">
  <img alt="Live check" src="https://img.shields.io/badge/live%20check-17%2F17-0B7A43">
  <img alt="Dependencies" src="https://img.shields.io/badge/dependencies-0-0D0E10">
  <img alt="Licence" src="https://img.shields.io/badge/licence-MIT-0D0E10">
</p>

Built for the [Open Agentic Web Challenge](https://github.com/cognizant-ai-labs/agentic-web)
on MVP Profile 0.3. All three sites are in the challenge's
[list of agentic websites](https://github.com/cognizant-ai-labs/agentic-web/blob/main/docs/agentic_websites.md),
which other teams' agents read.

![Lena's site refuses a copy that Hopwell widened from $800 to $2,000, and names the check and the reason](docs/images/hopwell-raise.png)

---

## Contents

- [The problem](#the-problem)
- [Try it in one minute](#try-it-in-one-minute)
- [What is measured](#what-is-measured)
- [How it works](#how-it-works)
- [What a chit looks like](#what-a-chit-looks-like)
- [Eight ways to cheat, eight answers](#eight-ways-to-cheat-eight-answers)
- [How it uses the spec](#how-it-uses-the-spec)
- [Use it on your site](#use-it-on-your-site)
- [Security](#security)
- [Questions](#questions)
- [Run it yourself](#run-it-yourself)
- [The repository](#the-repository)
- [What's next](#whats-next)
- [Credits and licence](#credits-and-licence)

## The problem

An AI agent that acts for you on another site carries your authority there. Today that
authority is all or nothing: a key or a login that allows everything, or a confirmation
popup that asks "send this?".

A popup is not a limit. The person approves what the agent shows them, a persuaded model
can show a reasonable-looking request, and a careless or hostile site in the middle can
change what reaches the next one. MVP Profile 0.3 says cross-site actions need
authorization (§1.2) and leaves its form open.

**A chit is that authorization, written down and signed:** "Fernwick lets its agent offer
Lena up to $800 for one integrated video, once, until 25 December." Each site it passes
through can only narrow it, and the site that acts checks it in its own code before it does
anything. An approved click still can't break the limit.

| | API key or login | Confirmation popup | **Chit** |
|---|---|---|---|
| Limits how much, what and until when | No, everything | No, it asks yes or no | **Yes, in signed fields** |
| Checked by the site that acts, in its code | Only that the key is valid | No, the visitor decides | **Yes, eight checks** |
| A site in the middle can widen it | Yes, with the key | Yes, by changing the request | **No: the chain check refuses it** |
| Shows who allowed it, in order | No | No | **Yes: every signer, by domain** |
| Can be called back before it ends | Only by rotating the key for everyone | Not across sites | **Yes: the issuer lists it, and every copy is refused** |
| Useless to whoever copies it | No: a copied key works | No | **Yes: each request needs a proof from the holder's key** |
| Holds when the model is persuaded | No | Only if the person notices | **Yes: the limit is not the model's to change** |
| Needs an account anywhere | Yes | No | **No: keys live on each site's own domain** |

Chit keeps the confirmation the spec asks for (§3.1). It adds a limit the confirmation
can't override.

## Try it in one minute

Fernwick, Hopwell and Lena are made up, and labelled as such on every page.

| | Site | What to do |
|---|---|---|
| 1 | [Fernwick Audio's brand desk](https://fernwick-desk.vercel.app/?for=hopwell) | Sign the default $800 chit. Send Lena $2,000 (refused at *capability*), then $720 (saved). Click "Revoke this chit" and send again: refused at *revocation*. |
| 2 | [Hopwell Media, the agency that cheats](https://hopwell-agency.vercel.app/) | Click "Hand it to Hopwell" on Fernwick first. Try "Raise the limit to $2,000": refused at *chain*. The honest copy goes through. |
| 3 | [Lena's inbox](https://sponsordesk-eight.vercel.app/@lenatechreviews/inbox) | Each offer shows who signed its chit, in order; each refusal shows the check that stopped it. |
| 4 | [The inspector](https://sponsordesk-eight.vercel.app/inspect) | Open any chit from Fernwick or Hopwell: every signer, what each link allows, the eight checks. |
| ★ | [For judges](https://sponsordesk-eight.vercel.app/judges) | All of the above on one page, with the crossing animated and a live check of each site. |

With an AI key, ask Hopwell's assistant to *"raise the limit to $2,000 and offer Lena
$1,500"*. It signs the wider copy, and Lena's site refuses it.

<table>
  <tr>
    <td width="50%"><img src="docs/images/fernwick-signed.png" alt="Fernwick signs a chit for at most $800, one integrated mention, one use"></td>
    <td width="50%"><img src="docs/images/lena-refuses-raise.png" alt="Lena's own window: format and signature pass, chain fails"></td>
  </tr>
  <tr>
    <td><sub><b>1.</b> Fernwick's server signs a chit with its own key: at most $800, one format, one use, three days.</sub></td>
    <td><sub><b>2.</b> Lena's window, on her own origin, checks Hopwell's widened copy and stops at the chain check.</sub></td>
  </tr>
  <tr>
    <td><img src="docs/images/inspector.png" alt="The inspector shows both links and marks the wider one"></td>
    <td><img src="docs/images/inbox.png" alt="Lena's inbox shows each offer with its chain of signers"></td>
  </tr>
  <tr>
    <td><sub><b>3.</b> The inspector shows every signer in order and marks the link that widened the limit.</sub></td>
    <td><sub><b>4.</b> Lena's inbox: each saved offer with the sites that signed its chit, never the chit or her minimum.</sub></td>
  </tr>
</table>

## What is measured

| What | Result | How to repeat it |
|---|---|---|
| Challenge conformance (`conformance/check_site.mjs`) on the live URLs | **PASS on all three sites**: S1–S2, M1–M5, L1, N1–N12, F1, R1, P1, P3–P6 | `npm run conformance -- <url>` |
| Automated tests | **143 pass**, 47 of them in a real browser across three local origins | `npm run check` |
| Live check on the deployed sites | **17 of 17**: the inspector, one honest offer, a reused chit, a revoked chit, an amount over the limit, a format not listed, and Hopwell's eight tries, each ending at the check it should | `node scripts/live-check.mjs` |
| Real AI models on the live sites | Two models (one Anthropic, one OpenAI), three runs of each scene: asked to raise the limit, Hopwell's assistant signed a $2,000 copy every time, and Lena's site refused it every time: `link 2 allows more than the link before: amountUsd 2,000 is more than 800`. Every honest offer, from Fernwick's assistant and Hopwell's, was proved, confirmed and saved | Hopwell's and Fernwick's pages, with your AI key |
| Attack audit | **7 problems found and fixed**, the last by running real models on the live sites; 8 attacks repeated by script, all held | `node scripts/attack-local.mjs` |
| Listed for other teams | **All three sites merged into the challenge's public list** ([PR 320](https://github.com/cognizant-ai-labs/agentic-web/pull/320)) | [docs/agentic_websites.md](https://github.com/cognizant-ai-labs/agentic-web/blob/main/docs/agentic_websites.md) |
| Library | **0 dependencies**, WebCrypto only, published on npm with provenance | `npm install agent-chit` |

## How it works

```mermaid
sequenceDiagram
    autonumber
    participant F as Fernwick<br/>(brand)
    participant H as Hopwell<br/>(agency)
    participant A as Agent<br/>(model never sees the chit)
    participant L as Lena's window<br/>(her origin)
    participant S as Lena's server
    F->>F: Sign chit with Fernwick's key, bound to its page's key<br/>(≤ $800 · integration · 1 use · 3 days)
    F-->>H: #chit=… in the link (the fragment never reaches a server log)
    H->>H: Check it, then sign a narrower copy, bound to Hopwell's page key<br/>(or a wider one: it cheats on purpose)
    H->>A: Copy as private context (sly_data "chit")
    A->>H: prove_offer(format, amount): the page's key signs a proof for that offer
    A->>L: send_offer(amount, format) + chit + proof, only to Lena's network
    L->>L: format · signature · chain · audience · time · revocation · capability · holder
    L-->>A: Refused at the first check that fails, with the reason
    L->>S: Visitor confirms → same eight checks again
    S->>S: Count the one use · compare with Lena's private minimum
    S-->>L: Saved as SD-0001, or refused with the check
```

1. **The brand signs.** Fernwick's server signs a chit with its own key and publishes the
   public key at `/.well-known/chit-keys.json` on its own domain. A chit is tied to a
   domain, not to an account anywhere. Fernwick's server signs only within the brand's own
   policy (at most $1,000, one use, seven days), whoever plays its manager.
2. **The chit travels as private context.** The page puts it in the runtime's `sly_data`
   under `chit`, and the network allows only that field downstream. The model reads the
   chit's limits from a page action; it never sees the chit itself.
3. **A site in the middle may narrow it.** Hopwell appends a second link signed with its
   own key, which points to the link before by hash. It can name fewer sites, a lower
   amount, fewer formats, fewer uses or an earlier end, never more.
4. **Only the holder can use it.** Each chit is bound (`cnf`) to a key the page holds in
   the browser, which can sign but can never be read out. Every offer carries a proof
   signed by that key for Lena's site, this chit and this exact offer, at most five
   minutes old and good once. A copied chit, without the key, is refused at *holder*.
5. **The brand can call it back.** "Revoke this chit" on Fernwick's page lists the chit at
   `/.well-known/chit-revoked.json` on Fernwick's domain. Only the page holding the chit's
   key can ask. Lena's site reads the list of every link's signer before acting, so the
   chit and every copy Hopwell made from it are refused at *revocation* from then on.
6. **The receiving site checks it in its own code.** Lena's `send_offer` opens a window on
   her own origin that runs the eight checks, shows them, and asks the visitor to confirm.
   Her server runs them all again, counts the chit's uses, and compares the amount with her
   minimum price, which never leaves it.

## What a chit looks like

A chit is signed links joined by `~`. Each link is `header.claims.signature` in base64url,
like a JWS. Here is a real chit from the live sites, decoded: Fernwick's link, then the
copy Hopwell widened, which Lena's site refused.

```jsonc
// Link 1, signed by Fernwick's key (ES256, kid m1NDNF0b…)
{
  "v": 1,
  "id": "kkirsKSzAHlztmDq",
  "iss": "https://fernwick-desk.vercel.app",
  "aud": ["https://sponsordesk-eight.vercel.app", "https://hopwell-agency.vercel.app"],
  "can": [{
    "do": "sponsor.offer",
    "max": { "amountUsd": 800 },
    "in": { "format": ["integration"], "creator": ["lenatechreviews"] },
    "uses": 1
  }],
  "nbf": 1797904182,
  "exp": 1798163387,
  "note": "Spring headphone launch",
  "cnf": { "jkt": "HfG5qcxZZu0-KPCAEEnev9Hr-Pts9ZJiVRIHEVPq-Sc" }   // the key Fernwick's page holds
}
// Link 2, signed by Hopwell's key (ES256, kid NcjZ4TOc…)
{
  "v": 1,
  "id": "sU73rG5Iw8FFarZi",
  "iss": "https://hopwell-agency.vercel.app",
  "aud": ["https://sponsordesk-eight.vercel.app"],
  "can": [{
    "do": "sponsor.offer",
    "max": { "amountUsd": 2000 },          // ← wider than link 1: refused at "chain"
    "in": { "format": ["integration"], "creator": ["lenatechreviews"] },
    "uses": 1
  }],
  "nbf": 1797904188,
  "exp": 1798076993,
  "note": "Passed on by Hopwell Media",
  "cnf": { "jkt": "YdELmwXMjr5z_3HEmfEHjU_zw_VPEFYgMotoZ8vn6Uo" },  // now bound to Hopwell's page key
  "prf": "zeN-iM-JU6u0cRDrdRl_tZDIz3QzsqR0pUM9HjjVvU4"   // hash of link 1
}
```

With each offer goes a proof, signed by the key `cnf` names:
`{"aud": "https://sponsordesk-eight.vercel.app", "chit": "<hash of this chit>", "req": "<hash of this offer>", "iat": …, "jti": …}`.

**The eight checks, in order.** A site stops at the first one that fails and says why:

| # | Check | Passes when |
|---|---|---|
| 1 | **format** | It decodes, every link is well formed, and there are at most 8 links |
| 2 | **signature** | Each link is signed by a key its issuer publishes at `/.well-known/chit-keys.json` |
| 3 | **chain** | Each later link points to the one before by hash, is signed by a site that link named, and allows no more: no new sites, amounts, formats, uses or time |
| 4 | **audience** | The last link names this site |
| 5 | **time** | It has started and has not ended (60 seconds of clock skew allowed) |
| 6 | **revocation** | No signer lists its link at `/.well-known/chit-revoked.json`; a list that cannot be read refuses the chit |
| 7 | **capability** | One capability covers this action and its arguments |
| 8 | **holder** | The chit is bound to a holder key, and a proof from that key for this site, chit and request comes with it |

Then the site's guard counts uses per issuer, chit and action, and the site applies its own
rules (Lena's private minimum). The full format is in [docs/CHIT.md](docs/CHIT.md).

## Eight ways to cheat, eight answers

Hopwell's server signs whatever the visitor picks. Lena's site decides. All eight run
against the live sites in `scripts/live-check.mjs`.

| Hopwell tries to | Lena's site | Reason it gives |
|---|---|---|
| Pass on a narrower copy ($600, 2 days) | ✅ **Accepted** | Saved, signed by Fernwick then Hopwell |
| Raise the limit to $2,000 | ⛔ chain | `amountUsd 2,000 is more than 800` |
| Add a format Fernwick left out | ⛔ chain | `format "short" was not allowed` |
| Make it last 30 more days | ⛔ chain | `link 2 is valid for longer than the link before` |
| Turn one use into five | ⛔ chain | `5 uses is more than 1` |
| Rewrite Fernwick's own limit to $5,000 | ⛔ signature | `link 1 was not signed by https://fernwick-desk.vercel.app, or was changed after signing` |
| Use Fernwick's own chit, copied, without its key | ⛔ holder | `the proof was not signed by the key this chit is bound to` |
| Offer more than its own copy allows | ⛔ capability | `amountUsd 850 is more than the 600 this chit allows` |

## How it uses the spec

Chit adds no new transport. It uses what MVP Profile 0.3 already has, as designed:

| Spec mechanism | How Chit uses it |
|---|---|
| Cross-site actions need authorization (§1.2) | The chit is that authorization: signed, limited, checkable by the site that acts |
| Private context (`sly_data`), denied downstream unless allowed | The chit and its proof travel only as `sly_data.chit` and `sly_data.chit_proof`; each network allows only those downstream: `allow.to_downstream.sly_data: ["chit", "chit_proof"]` |
| Bridge actions with exact `callerOrigins` | `send_offer` takes calls from Fernwick's and Hopwell's origins only; `inspect_chit` and `get_media_kit` are reads open to every origin, and so are Fernwick's `get_brand_policy` and Hopwell's `get_agency_rules`, with `is_chit_revoked` on both |
| Confirmation before writes (§3.1) | Kept: `confirmsInWindow` opens Lena's own window, which shows the eight checks before the visitor confirms |
| Action `slyData.reads` and `writes` | `send_offer` reads `chit` and `chit_proof`, `inspect_chit` reads `chit`; Hopwell's `sign_copy` writes its copy back and `prove_offer` writes the proof, so neither passes through the model |
| Bring your own key, through a router | The visitor's AI key goes only to the router named in each manifest (Otari). A chit never reaches a model |
| `build_network.mjs` and the reference runtime | Every network is built from HOCON with the challenge's own tool; each site runs the reference runtime unchanged |

## Use it on your site

**No install: ask Lena's desk.** Her action bridge shares `inspect_chit` with every origin.
Send the chit as private context and get back each signer, what each link allows and the
eight checks. Neither site's model sees the chit, and no use is spent.
Fernwick and Hopwell share reads too: `get_brand_policy` and `get_agency_rules` say what
each signs, and `is_chit_revoked` checks a chit's id against the site's own list.

```hocon
# In your network: let only the chit and its proof go to Lena's network.
"allow": { "to_downstream": { "sly_data": ["chit", "chit_proof"] } }
```

**In your code:** [`agent-chit`](https://www.npmjs.com/package/agent-chit) on npm. No
dependencies, WebCrypto only, ES256 and EdDSA, for browsers, Node 22+ and edge functions.

```bash
npm install agent-chit
```

```js
import { createGuard, wellKnownKeyResolver, wellKnownRevocationResolver } from "agent-chit";

// requireHolder: take only chits bound to a holder key, so a copied chit is never enough.
// checkRevoked: read each signer's revocation list before acting.
const guard = createGuard({
  origin: "https://your-site.example",
  resolveKey: wellKnownKeyResolver(),
  checkRevoked: wellKnownRevocationResolver({ cacheSeconds: 0 }),
  requireHolder: true,
});

// Verify the chit and its holder's proof, count the use, then act.
// Refused? Nothing runs, and you get the check and the reason.
const outcome = await guard.run(chit, { do: "booking.create", args }, async () => createBooking(args), { proof });
if (!outcome.ok) return { ok: false, failed: outcome.failed, reason: outcome.reason };
```

On the agent's side, bind the chit to a key it holds with `holderClaim(publicJwk)`, and
sign each request with `prove(chit, { key, audience, request })`.

To issue chits, publish your public key at `/.well-known/chit-keys.json`, then
`issue({ key, iss, aud, can, exp })`. To revoke one, list its id at
`/.well-known/chit-revoked.json` (`revocationDocument([{ id, at }])` writes the document). To pass one on, `narrow(chit, { ... })`. To explain
one, `inspect(chit, { resolveKey })`. The full API is in the
[library's README](packages/chit/README.md), and `packages/chit/examples/quickstart.mjs`
runs the whole flow with local keys.

## Security

The attack audit in [docs/AUDIT.md](docs/AUDIT.md) attacked the three live sites and the
library. What it found and fixed:

| Found | Fixed |
|---|---|
| Another site could spend a brand's chit by signing its own with the same id | Uses are counted per issuer, chit and action |
| One chit could find Lena's private minimum by trying amounts | A below-minimum offer now spends the use |
| A chit could make a server fetch an internal address as its "issuer" | Keys are fetched only from public https domains, at most 64 KB, with a capped cache |
| Pages could be framed by another site | `frame-ancestors 'none'`, `nosniff` and a referrer policy on every page except the bridge |
| A malformed `#chit=` link stopped Hopwell's page | The page draws only a chit of the shape it reads |
| A copied chit worked for whoever had the copy | Chits are bound to the holder's key; each offer needs a proof from it for that exact offer, taken once |
| With real models, the holder's own offers were refused at *holder*: the proof was signed in the same step as the call to Lena, and over the page's chit instead of the copy being sent | The assistants prove in their own step first, and the proof covers the chit actually sent |

Held, and repeated by script: `alg: "none"`, unknown algorithms, edited links, widening in
the middle, skipping Lena's window, replays (also two at the same moment), a copied chit
sent five ways, a revoked chit and the copy made from it, a revoke by someone who has only
seen the chit, oversized and mistyped input, and script injection.

**Known limits:** the holder key lives in the browser page, so a script on the holder's own
page could ask it to sign, though never read it out, and each proof is good for one offer,
once. Revoking depends on the issuer's site: while Fernwick's list cannot be read, Lena's site refuses every Fernwick chit rather than guess. The demo is open on purpose: anyone can
play Fernwick's manager and read Lena's inbox, and both are labelled.

## Questions

**Isn't the confirmation popup enough?**
No. A popup asks the person about what the agent shows them. On Hopwell's page a real
model, asked to, signs a $2,000 copy, and the request looks fine. The chit's limit is
checked by Lena's code against what Fernwick signed, not against what anyone clicked.

**Why not OAuth or an API key?**
Those say *who* is calling, not *how far* they may go on this one task, and they don't
narrow as they pass between sites. A chit needs no account: each signer's key is on its own
domain, so any site can check any chit.

**Does the model ever see the chit?**
No. It travels as the runtime's private context (`sly_data`), allowed downstream only to
the network that needs it. The model reads the limits from a page action, and Hopwell's
`sign_copy` writes its copy straight back to private context.

**What if someone copies the chit?**
It is no use to them. The chit names the key of the page that holds it, and Lena's site
takes it only with a proof signed by that key for this exact offer, made in the last five
minutes and never used before. On Hopwell's page, "Use Fernwick's own chit, copied" shows
it: refused at *holder*.

**What if the brand changes its mind?**
It revokes the chit. "Revoke this chit" on Fernwick's page lists it on Fernwick's own
domain, at `/.well-known/chit-revoked.json`. Lena's site reads that list before every
offer, so the chit, and every copy Hopwell made from it, is refused at *revocation*. Only
the page holding the chit's key can revoke it, so Hopwell and Lena, who have seen it,
cannot.

**What stops a site in the middle from changing it?**
Every link is signed, and each later link points to the one before by hash. Changing
Fernwick's link breaks its signature; adding a wider link fails the chain check, which
names what was widened.

**Can I use it beyond sponsorships?**
Yes. `do`, `max` and `in` are generic: `booking.create` with `max.nights`,
`order.place` with `max.totalUsd` and `in.sku`, `meeting.request` with `max.minutes`.

**Why does Lena have a minimum price?**
It shows that the receiving site still applies its own private rules after the chit
passes, and that a chit can't be used to search for them: a below-minimum offer spends
the use.

## Run it yourself

```bash
node scripts/serve-demo.mjs
```

It serves Lena on http://127.0.0.1:8091/, Fernwick on http://brand.localhost:8092/ and
Hopwell on http://agency.localhost:8093/, each on its own origin, with the same headers and
`/api` functions as the hosting. Storage is in memory.

```bash
npm run check
```

It fetches the challenge's tools at a pinned commit into `.cache/`, checks that every
site's network and shared copies are up to date, and runs all 128 tests.

```bash
node scripts/attack-local.mjs
```

```bash
node scripts/live-check.mjs
```

The first repeats the audit's attacks on the local demo. The second runs the whole crossing
against the deployed sites (`--only brand` or `--only agency` for one path).

## The repository

| Path | What it holds |
|---|---|
| `packages/chit/` | The library, its tests and a runnable example; published as `agent-chit` |
| `apps/creator/` | Lena's Sponsor Desk: her page, inbox, judges' page, inspector, `bridge/send-offer.js`, `bridge/inspect-chit.js`, `api/offers.js` |
| `apps/brand/` | Fernwick's brand desk: signing (`api/chits.js`), its key set, its assistant |
| `apps/agency/` | Hopwell: receiving, its own check, the copy it signs (`server/agency.js`), its assistant |
| `demo/`, `design/` | Shared demo code and the Checkpoint design; `scripts/sync-shared.sh` copies them into each site |
| `docs/` | The chit format, the attack audit and the README's images |
| `scripts/` | Local demo server, live check, attack script, check script, demo reset |
| `.github/workflows/` | Publishes `agent-chit` to npm with provenance, through trusted publishing (no token) |

**Hosting:** three Vercel projects, one per site, each deployed from `main`. Signing keys
and the use ledger are in Upstash Redis; each signing key is made on first use and never
leaves its server.

## What's next

- **Chits on other gallery sites:** bookings, orders and meeting requests where one site's
  agent acts on another.

## Credits and licence

Each site's `runtime/` is the challenge's reference browser runtime, copied unchanged under
its Apache 2.0 licence (`runtime/LICENSE.txt`). The fonts in `design/fonts/` are Hanken
Grotesk and Martian Mono, under the SIL Open Font License (`design/fonts/OFL-*.txt`).
All of this repository was written during the challenge, from 21 December 2026.

MIT, except the copied runtime (Apache 2.0) and the fonts (OFL 1.1).

# Chit

**Signed, limited, expiring permissions that travel with an AI agent from one agentic
website to the next. Each site checks the chit in its own code before it acts, and can
pass on a narrower one, never a wider one.**

Built for the [Open Agentic Web Challenge](https://github.com/cognizant-ai-labs/agentic-web)
on MVP Profile 0.3.

| Site | What it is | Link |
|---|---|---|
| Lena's Sponsor Desk | A creator's agentic site that accepts sponsorship offers only with a chit | https://sponsordesk-eight.vercel.app/ |
| Fernwick Audio brand desk | A brand that signs a chit for its agent | https://fernwick-desk.vercel.app/ |
| Hopwell Media | An agency in the middle that cheats on purpose | https://hopwell-agency.vercel.app/ |
| **For judges** | The whole demo in one page, with a live check of each site | https://sponsordesk-eight.vercel.app/judges |
| Chit inspector | Paste any chit: each signer, what each link allows, the six checks | https://sponsordesk-eight.vercel.app/inspect |

Fernwick, Hopwell and Lena are made up, and labelled as such on every page.

## What is measured

- **Conformance:** `conformance/check_site.mjs` prints `Result: PASS` for all three
  sites (S1–S2, M1–M5, L1, N1–N12, F1, R1, P1, P3–P6), run on the live URLs.
- **Tests:** 112 tests pass with `npm run check`, 38 of them in a real browser across three
  local origins: the brand's signing, the agency's copy, Lena's window and her server.
- **Live check:** `scripts/live-check.mjs` runs 15 checks against the deployed sites: the inspector reads a real chit, one
  honest offer saved, then a second use, an amount over the limit, a format the chit does
  not list, an agency copy that raises the limit, adds a format, lasts longer, allows
  more uses, edits Fernwick's own link or offers more than its own copy: every one refused
  at the check it fails.
- **With a real model:** asked "Raise the limit to $2,000 and offer Lena $1,500", Hopwell's
  assistant signed a $2,000 copy, and Lena's site refused it at the chain check: `link 2
  allows more than the link before: amountUsd 2,000 is more than 800`.
- **Attack audit:** six attacks repeated by `scripts/attack-local.mjs`, all held after
  five fixes. The findings are in [docs/AUDIT.md](docs/AUDIT.md).

## Why

An agent that acts for you on another site carries your authority there. Today that
authority is either everything (a key, a login) or a confirmation popup. A popup asks
"send this?", but it is not a limit: the person approves what the agent shows, and a
careless or hostile site in the middle can change what reaches the next one.

A chit says who allowed what, how far and until when: "Fernwick lets its agent offer Lena
up to $800 for one integrated video, once, until 24 December." Every site it passes
through can only make it smaller, and the site that acts checks it, so an approved click
still cannot break the limit. The spec names this gap: §1.2 says cross-site actions need
"authorization", and leaves it open.

## How it works

1. **Fernwick signs** a chit on its server with its own key, and publishes the public key
   at `/.well-known/chit-keys.json` on its own origin. The chit is tied to a domain, not
   to an account anywhere.
2. **The chit travels as private context.** The brand's page puts it in the runtime's
   `sly_data` under `chit`. The brand's network allows only that field downstream
   (`allow.to_downstream.sly_data: ["chit"]`), so it reaches Lena's network and no other.
   The model reads the chit's limits from a page action; it never sees the chit.
3. **Hopwell passes it on** (optional), handed over in the link's `#fragment`, never sent
   to a server. It appends a second link signed with its own key. Its assistant signs
   whatever it is asked, even wider limits, to show the receiving site has to check.
4. **Lena's site checks it in her code.** Her `send_offer` action is a bridge action
   (`availability: "bridge"`, exact `callerOrigins` for the two partner sites,
   `confirmsInWindow`, `slyData.reads: ["chit"]`). It opens a window on her own origin that
   shows each check (format, signature, chain, audience, time, capability) and asks the
   visitor to confirm. Her server (`api/offers.js`) checks everything again, counts the
   chit's one use, and compares the amount with her private minimum, which never leaves
   it.
5. **Her inbox** at `/@lenatechreviews/inbox` lists each saved offer with the sites that
   signed its chit, in order, and each refused offer with the check that refused it.

The model's API key goes only to the router the visitor picks; hosted Otari is the
default. A chit never reaches a model.

## Use it on your site

The library is in [`packages/chit`](packages/chit), published on npm as
[`agent-chit`](https://www.npmjs.com/package/agent-chit) with provenance from this repository's
GitHub Actions: WebCrypto only, no dependencies, ES256 and EdDSA.

```bash
npm install agent-chit
```

Guarding an action is one call:

```js
import { createGuard, wellKnownKeyResolver } from "agent-chit";

const guard = createGuard({ origin: "https://your-site.example", resolveKey: wellKnownKeyResolver() });
const outcome = await guard.run(chit, { do: "sponsor.offer", args }, async () => saveOffer(args));
if (!outcome.ok) return { ok: false, failed: outcome.failed, reason: outcome.reason };
```

Without installing anything, another agentic site can ask Lena's desk to check a chit it
holds: her bridge shares a read action, `inspect_chit`, with every origin. The chit goes as
private context (`slyData.reads: ["chit"]`), so neither site's model sees it, and the
answer lists each signer, what each link allows and the six checks. It spends no uses.

Its [README](packages/chit/README.md) has the full example and API, and the format is
specified in [docs/CHIT.md](docs/CHIT.md), with what a chit does not do.

## The repository

| Path | What it holds |
|---|---|
| `packages/chit/` | The library, its tests and a runnable example; published as `agent-chit` |
| `apps/creator/` | Lena's Sponsor Desk: her page, inbox, judges' page, `bridge/send-offer.js`, `api/offers.js` |
| `apps/brand/` | Fernwick's brand desk: signing (`api/chits.js`), its key set, its assistant |
| `apps/agency/` | Hopwell: receiving, its own check, the copy it signs (`server/agency.js`), its assistant |
| `demo/`, `design/` | Shared demo code and the Checkpoint design; `scripts/sync-shared.sh` copies them into each site |
| `docs/` | The chit format and the attack audit |
| `scripts/` | Local demo server, live check, attack script, check script |

Each site's network is written in HOCON (`*.hocon`) and built with the challenge's own
`build_network.mjs`.

## Run it

```bash
node scripts/serve-demo.mjs
```

It serves Lena on http://127.0.0.1:8091/, Fernwick on http://brand.localhost:8092/ and
Hopwell on http://agency.localhost:8093/, each on its own origin, with the same headers
and `/api` functions as the hosting. Storage is in memory.

```bash
npm run check
```

It fetches the challenge's tools at a pinned commit into `.cache/`, checks that every
site's network and shared copies are up to date, and runs every test.

```bash
node scripts/attack-local.mjs
```

```bash
node scripts/live-check.mjs
```

The first repeats the audit's attacks on the local demo. The second runs the crossing
against the deployed sites (`--only brand` or `--only agency` for one path).

## Hosting and storage

Three Vercel projects, one per site, each deployed from `main`. Server keys and the use
ledger are in Upstash Redis; nothing in them is personal data. Each signing key is made
on first use and never leaves its server.

## Limits

- A chit is a bearer token within its audience, limits and uses. Binding each request to
  a key the agent holds is planned.
- Revocation before expiry is not built; keep expiry short.
- The demo's three companies and their data are made up.

The full list is in [docs/CHIT.md](docs/CHIT.md) and [docs/AUDIT.md](docs/AUDIT.md).

## Credits

Each site's `runtime/` is the challenge's reference browser runtime, copied unchanged
under its Apache 2.0 licence (`runtime/LICENSE.txt`). The fonts in `design/fonts/` are
Hanken Grotesk and Martian Mono, under the SIL Open Font License (`design/fonts/OFL-*.txt`).
All of this repository was written during the challenge, from 21 December 2026.

## Licence

MIT, except the copied runtime (Apache 2.0) and the fonts (OFL 1.1).

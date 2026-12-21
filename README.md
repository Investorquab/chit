# Chit

Chit lets a person give their AI agent a signed, limited, expiring permission that
travels with the agent from one agentic website to the next. Each site that receives
it checks it in its own code before acting, and can pass on a narrower chit, never a
wider one.

Built for the [Open Agentic Web Challenge](https://github.com/cognizant-ai-labs/agentic-web)
on MVP Profile 0.3.

## Status

Work in progress. What exists today:

- `packages/chit/` (npm name `agent-chit`, not published yet): issue a chit, pass on a
  narrower copy, verify it on the receiving site, and guard a site action with it,
  including use counts. ES256 and EdDSA, WebCrypto only, no dependencies. The format is
  in [docs/CHIT.md](docs/CHIT.md).
- `apps/creator/`: Sponsor Desk for one demo creator, Lena Okafor (example data), at
  https://sponsordesk-eight.vercel.app/. Other agent sites can read her media kit, and
  the two demo partner sites can send her an offer with a chit:
  - `bridge/send-offer.js` opens a window on Lena's site, checks the chit there and shows
    each check, and asks the visitor to confirm;
  - `api/offers.js` (a Vercel function) checks everything again, counts the chit's one
    use and keeps Lena's minimum price private (`server/offers.js`, `server/store.js`).
  - her page shows her media kit and the checks every agent's offer passes; her inbox, at
    `/@lenatechreviews/inbox`, lists each saved offer with the sites that signed its
    chit, in order, and the offers her server refused, with the check that refused each
    (never the chit or her minimum). Her own page's assistant answers questions and only
    notes an offer for the visit: offers reach her inbox from a brand's agent, with a chit.
- `apps/brand/`: the Fernwick Audio brand desk (a made-up brand), at
  https://fernwick-desk.vercel.app/. A visitor plays Fernwick's marketing manager:
  - signs a chit with Fernwick's server key (`api/chits.js`), which signs only within
    the brand's own ceiling (at most $1,000, one use, at most 7 days). The public key is
    at `/.well-known/chit-keys.json` (`api/keys.js`);
  - sends an offer to Lena's desk directly, with no AI model, or asks the brand's
    assistant, whose network calls Lena's as a partner and passes only the `chit`
    private field to it. The model reads the chit's limits, never the chit itself.
- `apps/agency/`: Hopwell Media, the agency in the middle, which cheats on purpose. It
  receives Fernwick's chit (handed over in the link's `#fragment`, never sent to a
  server), checks it, and passes on a copy with a second link signed by its own key
  (`server/agency.js`, key set at `/.well-known/chit-keys.json`). Its server signs
  whatever the visitor picks: an honest, narrower copy, or one that raises the limit,
  adds a format, lasts longer, allows more uses, edits Fernwick's own link, or offers
  more than its own copy allows. Lena's site accepts the first and refuses each of the
  others at the check it fails (chain, signature or capability).

Browser tests run the whole crossing on three local origins, from the brand page's real
signing to Lena's window and server: within the limit it is saved; a second use, an
amount over the limit, a format the chit does not list, a middle site that widened the
limit and a missing chit are all refused.

The attack audit is in `docs/AUDIT.md` (`node scripts/attack-local.mjs` repeats its attacks on the local demo).

A judges' page at `/judges` on Lena's site walks through the demo in about three minutes, with the crossing animated and a live check of each site's published keys.

## Run it locally

```bash
node scripts/serve-demo.mjs
```

It serves the creator on http://127.0.0.1:8091/, the brand on
http://brand.localhost:8092/ and the agency on http://agency.localhost:8093/, each on
its own host name, with the same headers and `/api` functions as the hosting.

`demo/`, `design/` and the library are shared; `scripts/sync-shared.sh` copies them into
each site, and the check fails when a copy is out of date.

## Check

```bash
npm run check
```

It fetches the challenge's tools at a pinned commit into `.cache/`, checks every site's
network and published files, and runs every test.

## Credits

Each site's `runtime/` is the challenge's reference browser runtime, copied unchanged
under its Apache 2.0 licence (`runtime/LICENSE.txt`). The fonts in `design/fonts/` are
Hanken Grotesk and Martian Mono, under the SIL Open Font License (`design/fonts/OFL-*.txt`).

## Licence

MIT, except the copied runtime (Apache 2.0) and the fonts (OFL 1.1).

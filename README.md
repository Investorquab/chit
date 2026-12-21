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
- `apps/brand/` and `apps/agency/`: placeholders for the Fernwick Audio brand desk and
  the Hopwell Media agency, which misbehaves on purpose. Both demo companies are made up.

A browser test runs the whole crossing on three local origins: within the limit it is
saved, and a second use, an amount over the limit, a middle site that widened the limit
and a missing chit are all refused.

Not built yet: the brand desk and agency pages, shared storage on the live site, and the
judges' page.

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

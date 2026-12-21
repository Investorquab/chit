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
  including use counts. ES256 and EdDSA, WebCrypto only, no dependencies. 25 tests
  cover each kind of refusal, and one runs the library in Chromium. The format is in
  [docs/CHIT.md](docs/CHIT.md).
- `apps/creator/`: a first Sponsor Desk site for one demo creator (example data). Brands
  can ask about her audience and send an offer, which the page asks the visitor to
  confirm. It passes every file and page check of the challenge's conformance script
  when run locally; the one real model request is not yet tested.

Not built yet: the brand desk, the cross-site check, and the hosted
sites.

## Check

```bash
npm run check
```

It fetches the challenge's tools at a pinned commit into `.cache/`, checks every site's
network and published files, and runs every test.

## Credits

`apps/creator/runtime/` is the challenge's reference browser runtime, copied unchanged
under its Apache 2.0 licence (`apps/creator/runtime/LICENSE.txt`).

## Licence

MIT, except the copied runtime (Apache 2.0).

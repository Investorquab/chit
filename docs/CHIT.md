# The chit format, version 1 (draft)

A chit is a permission a person gives their agent. It says what the agent may do, up to
how much, on which sites, and until when. The site that receives it checks it in its own
code. A site the chit names may pass on a narrower chit, never a wider one.

This document describes the format that `agent-chit` (in `packages/chit/`) issues and
verifies. It is a draft: it may change before version 1 is final.

## Token

A chit is one or more **links** joined by `~`. Each link is three base64url parts joined
by `.`, like a compact JWS:

```
header.claims.signature[~header.claims.signature]...
```

- At most 8 links, and at most 16,384 characters in total.
- The signature covers the ASCII bytes of `header.claims`.

### Header

```json
{"typ": "chit", "alg": "ES256", "kid": "<key id>"}
```

- **`alg`:** `ES256` (ECDSA P-256 with SHA-256, a 64-byte r‖s signature) or `EdDSA` (Ed25519). Nothing else is accepted, including `none`.
- **`kid`:** the base64url SHA-256 of the signer's public JWK. The JWK has only `crv`, `kty`, `x` and (for EC) `y`, serialised in that order with no spaces.

### Claims

```json
{
  "v": 1,
  "id": "q3V0b2tlbklE",
  "iss": "https://northbeam-audio.com",
  "aud": ["https://branddesk.app", "https://lena.sponsordesk.app"],
  "can": [{"do": "sponsor.offer", "max": {"amountUsd": 800}, "in": {"format": ["integration"]}, "uses": 1}],
  "nbf": 1798000000,
  "exp": 1798604800,
  "note": "Q1 creator campaign"
}
```

| Claim | Meaning |
| --- | --- |
| `v` | Format version, `1`. |
| `id` | 8 to 64 base64url characters, random. |
| `iss` | The signer's origin: `https://`, or `http://` on this computer only (`localhost`, `*.localhost`, `127.0.0.1`, `[::1]`). A bare origin, with no path. |
| `aud` | 1 to 50 bare origins that may act on this chit or pass it on, or `["*"]` for any site. |
| `can` | 1 to 20 capabilities (below). |
| `nbf`, `exp` | Valid from `nbf` until before `exp`, in whole seconds since 1970. |
| `note` | Optional text for people, at most 280 characters. |
| `prf` | On every link after the first: the base64url SHA-256 of the full previous link string. |

No other claims are allowed.

### Capabilities

```json
{"do": "sponsor.offer", "max": {"amountUsd": 800}, "in": {"format": ["integration", "short"]}, "uses": 1}
```

- **`do`:** the action, a name of 1 to 80 letters, digits, `_`, `.` or `-`.
- **`max`:** argument name → the largest number allowed.
- **`in`:** argument name → the list of allowed values (strings, numbers or booleans; 1 to 100 of them).
- **`uses`:** how many times a receiving site accepts this chit for this action. It is counted per first link's issuer, `id` and action, so passing on a new link does not reset the count, and a chit from another issuer that reuses the same `id` cannot spend it.

A request `{do, args}` is allowed by a capability when `do` matches, every `max` argument
is present and not above its limit, and every `in` argument is present and listed.

## Keys

Every signer publishes its public keys at `<origin>/.well-known/chit-keys.json`:

```json
{"keys": [{"kid": "<key id>", "alg": "ES256", "jwk": {"crv": "P-256", "kty": "EC", "x": "...", "y": "..."}}]}
```

A chit signed by `https://northbeam-audio.com` can only have come from whoever controls
that domain. That is how a creator tells a real brand from someone using its name.

## Verifying

A receiving site verifies a chit for one request, with its own origin as the audience.
The checks run in this order and stop at the first failure:

1. **Format:** every link decodes, and every claim is valid.
2. **Signature:** each link's key is published by its `iss`, matches `kid`, and verifies the signature.
3. **Chain:** for each link after the first:
   - `prf` is the hash of the link before;
   - its `iss` is named in the previous `aud` (or that `aud` is `*`);
   - its `aud` lists only origins the previous `aud` lists (or the previous is `*`);
   - its window lies inside the previous one;
   - every capability is covered by one of the previous link's capabilities: the same `do`, every `max` present and not higher, every `in` present and a subset, and `uses` present and not higher wherever the parent sets it.
4. **Audience:** the last link's `aud` names this site (or is `*`).
5. **Time:** now is at or after `nbf` (with 60 seconds of clock skew) and before `exp`.
6. **Capability:** a capability of the last link allows the request.
7. **Uses:** if that capability sets `uses`, this site has accepted fewer than that many requests for the same first-link issuer, `id` and action. A site may also count a use for a request it refuses on its own rules after the chit passed, such as a price below a private minimum, so a caller cannot search for that minimum one request at a time.

## What a chit does not do

- **It is a bearer token.** Any site that sees it can present it, within its audience, limits and uses. Keep audiences narrow and expiry short. Binding each request to a key the agent holds is planned.
- **It does not replace confirmation.** The agentic web spec (§3.1) still asks the visitor to confirm writes. The chit is the limit that holds even when a confirmation is clicked by mistake or under pressure.
- **It does not revoke.** A revocation list at the issuer's origin is planned.

## Related work

The idea of signed, attenuated delegation is not new. Chit is a small, browser-first
version for MVP Profile 0.3 agentic websites. Related work:
- capability tokens: UCAN and Biscuit;
- Google's AP2 mandates;
- [draft-nelson-agent-delegation-receipts](https://datatracker.ietf.org/doc/html/draft-nelson-agent-delegation-receipts-10);
- [Execution-Bound Authorization for Delegated AI Agents](https://arxiv.org/pdf/2612.00103);
- [Authenticated Delegation and Authorized AI Agents](https://arxiv.org/pdf/2501.09674).

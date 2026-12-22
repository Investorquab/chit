// Chit: signed, limited, expiring permissions for AI agents, checked by the site that
// receives them, and narrower at every hop.

export { generateSigningKey, importSigningKey, keySetDocument, keyId, publicJwk } from "./keys.js";
export { issue, narrow, decode, normalizeOrigin, ChitFormatError, MAX_LINKS } from "./token.js";
export { verify, inspect, CLOCK_SKEW_SECONDS } from "./verify.js";
export { normalizeCapability, covers, widening, allows, match, CapabilityError } from "./capabilities.js";
export { staticKeyResolver, wellKnownKeyResolver, isPublicHttps, KEY_SET_PATH } from "./resolve.js";
export { createGuard, MemoryUseLedger } from "./guard.js";

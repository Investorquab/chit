// Capabilities: what a chit allows, and the rules for narrowing it.
//
// A capability is plain JSON:
//   { "do": "sponsor.offer", "max": { "amountUsd": 800 }, "in": { "format": ["integration"] }, "uses": 1 }
// "do" names the action. "max" caps numeric arguments. "in" limits an argument to listed
// values. "uses" caps how many times the receiving site accepts it. A request must
// satisfy every constraint of one capability; an argument a constraint names must be
// present.

const NAME = /^[a-z][a-z0-9_.-]{0,79}$/i;

export class CapabilityError extends TypeError {}

/** Validate a capability and return a clean copy. Throws CapabilityError when malformed. */
export function normalizeCapability(cap) {
  if (!cap || typeof cap !== "object" || Array.isArray(cap)) throw new CapabilityError("a capability must be an object");
  const known = new Set(["do", "max", "in", "uses"]);
  for (const key of Object.keys(cap)) if (!known.has(key)) throw new CapabilityError(`unknown capability field "${key}"`);
  if (typeof cap.do !== "string" || !NAME.test(cap.do)) throw new CapabilityError('"do" must name an action');
  const out = { do: cap.do };
  if (cap.max !== undefined) {
    if (!cap.max || typeof cap.max !== "object" || Array.isArray(cap.max)) throw new CapabilityError('"max" must be an object');
    out.max = {};
    for (const [name, value] of Object.entries(cap.max)) {
      if (!NAME.test(name)) throw new CapabilityError(`bad argument name "${name}"`);
      if (typeof value !== "number" || !Number.isFinite(value) || value < 0) throw new CapabilityError(`"max.${name}" must be a number of 0 or more`);
      out.max[name] = value;
    }
  }
  if (cap.in !== undefined) {
    if (!cap.in || typeof cap.in !== "object" || Array.isArray(cap.in)) throw new CapabilityError('"in" must be an object');
    out.in = {};
    for (const [name, values] of Object.entries(cap.in)) {
      if (!NAME.test(name)) throw new CapabilityError(`bad argument name "${name}"`);
      if (!Array.isArray(values) || values.length === 0 || values.length > 100) throw new CapabilityError(`"in.${name}" must list 1 to 100 values`);
      for (const value of values) {
        if (!["string", "number", "boolean"].includes(typeof value)) throw new CapabilityError(`"in.${name}" values must be strings, numbers or booleans`);
      }
      out.in[name] = [...new Set(values)];
    }
  }
  if (cap.uses !== undefined) {
    if (!Number.isInteger(cap.uses) || cap.uses < 1) throw new CapabilityError('"uses" must be a whole number of 1 or more');
    out.uses = cap.uses;
  }
  return out;
}

/** True when every request that child allows, parent allows too. */
export function covers(parent, child) {
  return widening(parent, child) === null;
}

/**
 * How child allows more than parent, in plain words, or null when it does not.
 * Such as 'amountUsd 2,000 is more than 800' or 'format "dedicated" was not allowed'.
 */
export function widening(parent, child) {
  if (parent.do !== child.do) return `"${child.do}" is not "${parent.do}"`;
  for (const [name, limit] of Object.entries(parent.max ?? {})) {
    const childLimit = child.max?.[name];
    if (childLimit === undefined) return `it drops the limit on ${name}`;
    if (childLimit > limit) return `${name} ${formatNumber(childLimit)} is more than ${formatNumber(limit)}`;
  }
  for (const [name, values] of Object.entries(parent.in ?? {})) {
    const childValues = child.in?.[name];
    if (childValues === undefined) return `it drops the list of allowed ${name} values`;
    const extra = childValues.find((value) => !values.includes(value));
    if (extra !== undefined) return `${name} "${extra}" was not allowed`;
  }
  if (parent.uses !== undefined) {
    if (child.uses === undefined) return "it drops the limit on uses";
    if (child.uses > parent.uses) return `${child.uses} uses is more than ${parent.uses}`;
  }
  return null;
}

/**
 * Check one request against one capability.
 *
 * :return: {ok: true} or {ok: false, reason} in plain words.
 */
export function allows(cap, request) {
  if (cap.do !== request.do) return { ok: false, reason: `this chit does not allow "${request.do}"` };
  const args = request.args ?? {};
  for (const [name, limit] of Object.entries(cap.max ?? {})) {
    const value = args[name];
    if (typeof value !== "number" || !Number.isFinite(value)) return { ok: false, reason: `"${name}" is missing or not a number` };
    if (value > limit) return { ok: false, reason: `${name} ${formatNumber(value)} is more than the ${formatNumber(limit)} this chit allows` };
  }
  for (const [name, values] of Object.entries(cap.in ?? {})) {
    if (!(name in args)) return { ok: false, reason: `"${name}" is missing` };
    if (!values.includes(args[name])) return { ok: false, reason: `${name} "${args[name]}" is not one this chit allows (${values.join(", ")})` };
  }
  return { ok: true };
}

/** Find the first capability that allows the request, with the reason from the closest miss. */
export function match(caps, request) {
  let reason = `this chit does not allow "${request.do}"`;
  for (const cap of caps) {
    const result = allows(cap, request);
    if (result.ok) return { ok: true, cap };
    if (cap.do === request.do) reason = result.reason;
  }
  return { ok: false, reason };
}

function formatNumber(value) {
  return value.toLocaleString("en-US", { maximumFractionDigits: 2 });
}

// Base64url and JSON helpers that work the same in browsers and Node 22+.

const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });

export function bytesToBase64url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function base64urlToBytes(text) {
  if (typeof text !== "string" || !/^[A-Za-z0-9_-]*$/.test(text)) {
    throw new TypeError("not base64url");
  }
  const padded = text.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((text.length + 3) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export function utf8(text) {
  return encoder.encode(text);
}

export function jsonToBase64url(value) {
  return bytesToBase64url(utf8(JSON.stringify(value)));
}

export function base64urlToJson(text) {
  return JSON.parse(decoder.decode(base64urlToBytes(text)));
}

export async function sha256Base64url(text) {
  const digest = await globalThis.crypto.subtle.digest("SHA-256", utf8(text));
  return bytesToBase64url(new Uint8Array(digest));
}

export function randomId(byteLength = 12) {
  return bytesToBase64url(globalThis.crypto.getRandomValues(new Uint8Array(byteLength)));
}

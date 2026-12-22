// GET /.well-known/chit-revoked.json (rewritten here): the copies Hopwell revoked. None
// on this demo, but every signer publishes a list, so a receiving site can tell "nothing
// revoked" from "could not ask".

export default function handler(req, res) {
  res.setHeader("access-control-allow-origin", "*");
  res.setHeader("content-type", "application/json; charset=utf-8");
  res.setHeader("cache-control", "no-store");
  res.end(JSON.stringify({ revoked: [] }));
}

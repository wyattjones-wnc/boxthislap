// RFC 8291 key derivation and RFC 8188 aes128gcm single-record encoding.
const encoder = new TextEncoder();
const decode = (value) => Uint8Array.from(atob(value.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const join = (...parts) => {
  const result = new Uint8Array(parts.reduce((size, part) => size + part.length, 0));
  let offset = 0;
  for (const part of parts) { result.set(part, offset); offset += part.length; }
  return result;
};
async function derive(input, salt, info, length) {
  const key = await crypto.subtle.importKey("raw", input, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, key, length * 8));
}

export async function encryptPushPayload(keys, payload) {
  const plaintext = encoder.encode(JSON.stringify(payload));
  // 4096-byte push service limit minus header (86), GCM tag (16), delimiter (1).
  if (plaintext.length > 3993) throw new Error("Push notification exceeds the payload limit.");
  const receiverPublic = decode(keys.p256dh);
  const receiver = await crypto.subtle.importKey("raw", receiverPublic, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const sender = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const senderPublic = new Uint8Array(await crypto.subtle.exportKey("raw", sender.publicKey));
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: receiver }, sender.privateKey, 256));
  const ikm = await derive(shared, decode(keys.auth), join(encoder.encode("WebPush: info\0"), receiverPublic, senderPublic), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const contentKey = await derive(ikm, salt, encoder.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await derive(ikm, salt, encoder.encode("Content-Encoding: nonce\0"), 12);
  const key = await crypto.subtle.importKey("raw", contentKey, "AES-GCM", false, ["encrypt"]);
  const ciphertext = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, key, join(plaintext, new Uint8Array([2]))));
  const header = new Uint8Array(5);
  new DataView(header.buffer).setUint32(0, 4096);
  header[4] = senderPublic.length;
  return join(salt, header, senderPublic, ciphertext);
}

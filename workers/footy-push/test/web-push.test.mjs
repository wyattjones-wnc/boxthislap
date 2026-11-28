import assert from 'node:assert/strict';
import test from 'node:test';
import { createECDH, hkdfSync, createDecipheriv } from 'node:crypto';
import { encryptPushPayload } from '../src/web-push.js';

test('browser can decrypt RFC 8291 payload with its subscription keys', async () => {
  const receiver = createECDH('prime256v1');
  const publicKey = receiver.generateKeys();
  const auth = Buffer.from('0123456789abcdef');
  const payload = { notifications: [{ title: 'Formula 1 deadline', body: '1 hour remaining', url: './#formula-1-2026-weekly' }] };
  const keys = { p256dh: publicKey.toString('base64url'), auth: auth.toString('base64url') };
  const encrypted = Buffer.from(await encryptPushPayload(keys, payload));
  const salt = encrypted.subarray(0, 16);
  assert.equal(encrypted.readUInt32BE(16), 4096);
  assert.equal(encrypted[20], 65);
  const sender = encrypted.subarray(21, 86);
  const shared = receiver.computeSecret(sender);
  const ikm = hkdfSync('sha256', shared, auth, Buffer.concat([Buffer.from('WebPush: info\0'), publicKey, sender]), 32);
  const cek = hkdfSync('sha256', ikm, salt, 'Content-Encoding: aes128gcm\0', 16);
  const nonce = hkdfSync('sha256', ikm, salt, 'Content-Encoding: nonce\0', 12);
  const decipher = createDecipheriv('aes-128-gcm', Buffer.from(cek), Buffer.from(nonce));
  decipher.setAuthTag(encrypted.subarray(-16));
  const plaintext = Buffer.concat([decipher.update(encrypted.subarray(86, -16)), decipher.final()]);
  assert.equal(plaintext.at(-1), 2);
  assert.deepEqual(JSON.parse(plaintext.subarray(0, -1)), payload);
  assert.notDeepEqual(Buffer.from(await encryptPushPayload(keys, payload)), encrypted);
  await assert.rejects(encryptPushPayload(keys, { body: 'x'.repeat(4000) }), /payload limit/);
});

import assert from "node:assert/strict";
import test from "node:test";
import {
  decryptBytes,
  decryptText,
  encryptBytes,
  encryptText,
  isSyncableSettingKey,
} from "../src/cloud-sync.mjs";

test("E2EE text encryption round-trips and rejects wrong passphrases", () => {
  const secret = "my-strong-research-passphrase";
  const payload = JSON.stringify({ theme: "nord", memory: "LLM reasoning" });
  const encrypted = encryptText(payload, secret);
  assert.notEqual(encrypted, payload);
  assert.equal(encrypted.includes("LLM reasoning"), false);
  assert.equal(decryptText(encrypted, secret), payload);
  assert.throws(() => decryptText(encrypted, "wrong-passphrase"), /SYNC_DECRYPT_FAILED/);
  assert.throws(() => decryptText(encrypted, ""), /SYNC_PASSPHRASE_REQUIRED/);
});

test("E2EE binary encryption round-trips PDFs and detects tampering", () => {
  const secret = "pdf-e2ee-passphrase";
  const pdf = Buffer.from("%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\n");
  const encrypted = encryptBytes(pdf, secret);
  assert.equal(encrypted.subarray(0, 4).toString("utf8"), "GLSE");
  assert.deepEqual(decryptBytes(encrypted, secret), pdf);
  const tampered = Buffer.from(encrypted);
  tampered[tampered.length - 1] ^= 0xff;
  assert.throws(() => decryptBytes(tampered, secret), /SYNC_DECRYPT_FAILED/);
});

test("syncable setting key allowlist includes preferences and memory, excludes secrets", () => {
  assert.equal(isSyncableSettingKey("theme"), true);
  assert.equal(isSyncableSettingKey("glossa-agent-memory-global-v1"), true);
  assert.equal(isSyncableSettingKey("glossa-agent-memory-project-v1:%2Fpaper"), true);
  assert.equal(isSyncableSettingKey("glossa-library-feeds-v1:%2Fpaper"), true);
  assert.equal(isSyncableSettingKey("glossa-cloud-sync-v1"), false);
  assert.equal(isSyncableSettingKey("recent-projects"), false);
});

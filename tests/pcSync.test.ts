/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";

import { applyReceived, type ApplyTarget, formatCode, keyIdFor, normalizeCode, parseLoginPayload, parsePayload, revFor } from "../src/js/plugins/pcSync/keys";
import { candidates, isPrivateV4, loginUrl, syncUrl } from "../src/js/plugins/pcSync/net";

const CODE = "ABCDEFGHJKMNPQRS";

test("合言葉：ハイフン・空白・小文字を受け付け、使わない文字や長さ違いは断る", () => {
    assert.equal(normalizeCode("abcd-efgh-jkmn-pqrs"), CODE);
    assert.equal(normalizeCode(" ABCD EFGH JKMN PQRS "), CODE);
    assert.equal(normalizeCode("ABCD-EFGH-JKMN-PQR0"), null, "0 は使わない");
    assert.equal(normalizeCode("ABCD-EFGH-JKMN"), null);
    assert.equal(normalizeCode(42), null);
    assert.equal(formatCode(CODE), "ABCD-EFGH-JKMN-PQRS");
});

test("合言葉からの名前と印は、Windows 版（WebCrypto の SHA-256）と同じ計算", () => {
    const sha = (text: string) => createHash("sha256").update(text, "utf8").digest("hex");
    assert.equal(keyIdFor(CODE), sha(`nexcord-phone-sync:id:${CODE}`).slice(0, 32));
    const payload = JSON.stringify({ format: "nexcord-phone-sync", version: 1, mirei: { geminiKey: "k" } });
    assert.equal(revFor(CODE, payload), sha(`nexcord-phone-sync:rev:${CODE}\n${payload}`).slice(0, 16));
    assert.notEqual(keyIdFor(CODE), keyIdFor("ABCDEFGHJKMNPQRT"));
});

test("受け取った中身：知っている項目だけを読み、形が違えば null", () => {
    assert.deepEqual(parsePayload(JSON.stringify({ format: "nexcord-phone-sync", version: 1, mirei: { geminiKey: "g", allowDMs: true, summaryCount: 80, evil: "x", groqKey: { a: 1 } } })),
        { geminiKey: "g", allowDMs: true, summaryCount: 80 });
    assert.equal(parsePayload("{"), null);
    assert.equal(parsePayload(JSON.stringify({ format: "other", version: 1, mirei: {} })), null);
    assert.equal(parsePayload(JSON.stringify({ format: "nexcord-phone-sync", version: 2, mirei: {} })), null);
});

function fakeTarget(values: Record<string, unknown>): ApplyTarget {
    return {
        get: key => values[key],
        set: (key, value) => { values[key] = value; },
        choices: key => key === "translateTo" ? ["Japanese", "English"] : null,
        range: key => key === "summaryCount" ? { min: 10, max: 150 } : null
    };
}

test("設定に入れる：空のキーで iPhone のキーを消さない・選択肢にない値は入れない・範囲に収める", () => {
    const values: Record<string, unknown> = { geminiKey: "phone", groqKey: "", translateTo: "Japanese", summaryCount: 50, allowDMs: false };
    const changed = applyReceived({ geminiKey: "", groqKey: " pc-groq ", translateTo: "Klingon", summaryCount: 999, allowDMs: true }, fakeTarget(values));
    assert.deepEqual(changed, ["groqKey", "allowDMs", "summaryCount"]);
    assert.equal(values.geminiKey, "phone");
    assert.equal(values.groqKey, "pc-groq");
    assert.equal(values.translateTo, "Japanese");
    assert.equal(values.summaryCount, 150);
    assert.deepEqual(applyReceived({ groqKey: "pc-groq" }, fakeTarget(values)), [], "同じ値なら何もしない");
    assert.deepEqual(applyReceived({ allowDMs: "yes" }, fakeTarget(values)), [], "型が違えば入れない");
});

test("PC を探す：同じ Wi-Fi の中のアドレスだけ、前の PC を先に、近い番号から", () => {
    assert.ok(isPrivateV4("192.168.1.5") && isPrivateV4("10.0.0.1") && isPrivateV4("172.20.1.1"));
    assert.ok(!isPrivateV4("8.8.8.8") && !isPrivateV4("172.32.0.1") && !isPrivateV4("192.168.1.300") && !isPrivateV4("example.com"));
    const list = candidates("192.168.1.10", "192.168.1.40");
    assert.equal(list[0], "192.168.1.40");
    assert.deepEqual(list.slice(1, 4), ["192.168.1.9", "192.168.1.11", "192.168.1.8"]);
    assert.equal(list.length, 253, "自分を除いた 253 個（前の PC は先頭に 1 回だけ）");
    assert.ok(!list.includes("192.168.1.10"));
    assert.deepEqual(candidates(null, "8.8.8.8"), [], "外のアドレスには行かない");
    assert.equal(syncUrl("192.168.1.40", "ab".repeat(16), true), `http://192.168.1.40:47811/nexcord/phone-sync/v1/${"ab".repeat(16)}/rev`);
});

test("PC でログイン：正しい形なら token を返し、形・版・古さが違えば受け取らない", () => {
    // 本物のトークンに見えないよう、形だけ同じダミーを組み立てる
    const token = ["a".repeat(24), "b".repeat(6), "c".repeat(38)].join(".");
    const now = 1_800_000_000_000;
    const make = (extra: Record<string, unknown> = {}) => JSON.stringify({ format: "nexcord-phone-login", version: 1, token, createdAt: now - 30_000, ...extra });
    assert.equal(parseLoginPayload(make(), now), token);
    assert.equal(parseLoginPayload("not json", now), null);
    assert.equal(parseLoginPayload(make({ format: "nexcord-phone-sync" }), now), null);
    assert.equal(parseLoginPayload(make({ version: 2 }), now), null);
    assert.equal(parseLoginPayload(make({ token: "abc" }), now), null);
    assert.equal(parseLoginPayload(make({ createdAt: now - 11 * 60_000 }), now), null);
    assert.equal(parseLoginPayload(make({ createdAt: "x" }), now), null);
});

test("PC でログイン：受け取り先", () => {
    assert.equal(loginUrl("192.168.1.20", "0".repeat(32)), `http://192.168.1.20:47811/nexcord/phone-sync/v1/${"0".repeat(32)}/login`);
});

test("Nexcord のログイン画面：Discord の答えを読み分ける", async () => {
    const { readLoginAnswer, normalizeMfaCode } = await import("../src/js/plugins/pcSync/loginFlow");
    const token = ["a".repeat(24), "b".repeat(6), "c".repeat(38)].join(".");
    assert.deepEqual(readLoginAnswer({ token }), { kind: "token", token });
    const mfa = readLoginAnswer({ mfa: true, ticket: "t1", totp: true, sms: false, backup: true, webauthn: "{}" });
    assert.equal(mfa.kind, "mfa");
    if (mfa.kind === "mfa") {
        assert.deepEqual(mfa.methods, ["totp", "backup"]);
        assert.equal(mfa.passkey, true);
    }
    assert.equal(readLoginAnswer({ captcha_key: ["captcha-required"], captcha_sitekey: "x" }, 400).kind, "captcha");
    const wrong = readLoginAnswer({ code: 50035, errors: { login: { _errors: [{ code: "INVALID_LOGIN" }] } } }, 400);
    assert.equal(wrong.kind, "error");
    if (wrong.kind === "error") assert.match(wrong.message, /パスワードが違います/);
    const badCode = readLoginAnswer({ code: 60008, message: "Invalid two-factor code" }, 400);
    if (badCode.kind === "error") assert.match(badCode.message, /コードが違います/);
    assert.equal(normalizeMfaCode("totp", "123 456"), "123456");
    assert.equal(normalizeMfaCode("totp", "12345"), "");
    assert.equal(normalizeMfaCode("backup", "ABCD-1234"), "abcd1234");
    assert.equal(normalizeMfaCode("backup", "abc"), "");
});

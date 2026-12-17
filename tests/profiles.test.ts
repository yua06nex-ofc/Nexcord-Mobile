/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// NexcordProfiles の書き出し・取り込みの形と、同期サーバーとのやりとりを確かめる

import assert from "node:assert/strict";
import { test } from "node:test";

import { fromBase64Source } from "../src/js/plugins/nexcordProfiles/random";
import { applySnapshot, deepMerge, formatTime, isSafeObject, makeSnapshot, parseProfiles, removeProfile, renameProfile, syncFileName, upsertProfile } from "../src/js/plugins/nexcordProfiles/snapshot";
import { authHeader, checkUrl, download, syncErrorText, upload } from "../src/js/plugins/nexcordProfiles/sync";

const ios = () => ({
    plugins: { NexcordShield: { enabled: true, tokenGuard: false }, NexcordProfiles: { syncPassword: "秘密" }, Signature: { name: "a" } },
    theme: { preset: "night" },
    startupAnimation: false,
    gradientApplied: true
});

test("iOS の書き出しは自分の同期設定と端末の様子を含めない", () => {
    const data = JSON.parse(makeSnapshot(ios()));
    assert.equal(data.settings.plugins.NexcordProfiles, undefined);
    assert.equal(data.settings.plugins.NexcordShield.tokenGuard, false);
    assert.deepEqual(data.mobile, { theme: { preset: "night" }, startupAnimation: false });
});

test("iOS どうしでは plugins と mobile を重ねる", () => {
    const target: Record<string, any> = { plugins: { NexcordShield: { enabled: false, linkWarnings: true }, NexcordProfiles: { syncUrl: "x" } }, gradientApplied: false };
    assert.equal(applySnapshot(target, makeSnapshot(ios())), "ok");
    assert.deepEqual(target.plugins.NexcordShield, { enabled: true, linkWarnings: true, tokenGuard: false });
    assert.deepEqual(target.plugins.NexcordProfiles, { syncUrl: "x" }, "同期の設定は変えない");
    assert.equal(target.theme.preset, "night");
    assert.equal(target.gradientApplied, false, "端末の様子は変えない");
});

test("Windows 版の書き出しは、iOS にあるプラグインの設定だけを取り込む", () => {
    const windows = JSON.stringify({ settings: { autoUpdate: true, plugins: { ClearURLs: { enabled: true }, BetterFolders: { enabled: true } } }, quickCss: "a{}" });
    const target: Record<string, any> = { plugins: {} };
    assert.equal(applySnapshot(target, windows, new Set(["ClearURLs"])), "ok");
    assert.deepEqual(target, { plugins: { ClearURLs: { enabled: true } } });
});

test("形の違うもの・危ないキーは取り込まない", () => {
    assert.equal(applySnapshot({}, "not json"), "format");
    assert.equal(applySnapshot({}, JSON.stringify({ quickCss: "" })), "format");
    assert.equal(applySnapshot({}, '{"settings":{"plugins":{"__proto__":{"x":1}}}}'), "format");
    assert.equal(isSafeObject(JSON.parse('{"a":{"constructor":1}}')), false);
    assert.deepEqual(deepMerge({ a: { b: 1, c: [1] } }, { a: { c: [2], d: 3 } }), { a: { b: 1, c: [2], d: 3 } });
});

test("プロファイルの一覧の操作", () => {
    const p = { id: "a", name: "仕事", savedAt: 1, data: "{}" };
    assert.deepEqual(parseProfiles(JSON.stringify([p, { id: 1 }, null])), [p]);
    assert.deepEqual(parseProfiles("壊れた"), []);
    const list = upsertProfile([p], { ...p, id: "b", name: "遊び" });
    assert.equal(list.length, 2);
    assert.equal(upsertProfile(list, { ...p, name: "新" })[0].name, "新");
    assert.equal(renameProfile(list, "a", "  名前 ")[0].name, "名前");
    assert.equal(renameProfile(list, "a", "  ")[0].name, "仕事");
    assert.deepEqual(removeProfile(list, "a").map(x => x.id), ["b"]);
    const at = new Date(2026, 0, 2, 3, 4).getTime();
    assert.equal(formatTime(at), "2026/01/02 03:04");
    assert.equal(syncFileName(at), "nexcord-settings-2026-01-02.nxsync");
});

test("同期先のアドレスと認証のヘッダーは Windows 版と同じ決まり", () => {
    assert.equal(checkUrl(" https://dav.example.com/n.nxsync "), "https://dav.example.com/n.nxsync");
    assert.equal(checkUrl("http://localhost:8080/x"), "http://localhost:8080/x");
    assert.equal(checkUrl("http://example.com/x"), null);
    assert.equal(checkUrl("https://u:p@example.com/x"), null);
    assert.equal(checkUrl("https://example.com/x#a"), null);
    assert.equal(authHeader("user", "pass"), `Basic ${Buffer.from("user:pass").toString("base64")}`);
    assert.equal(authHeader("", "tok"), "Bearer tok");
    assert.equal(authHeader("", ""), "");
    assert.equal(authHeader("a\n", "b"), null);
    assert.equal(syncErrorText(401, ""), "サーバーのユーザー名かパスワードが違います。");
    assert.equal(syncErrorText(0, "bad_url"), "同期先のアドレスが正しくありません。https:// から始まるアドレスを設定してください。");
});

test("同期サーバーへの送り受け", async () => {
    const calls: any[] = [];
    const fake = (status: number, body = "") => async (url: string, init: Record<string, unknown>) => {
        calls.push([url, init]);
        return { ok: status < 400, status, text: async () => body };
    };
    assert.deepEqual(await upload("https://s/x", "", "t", "data", fake(201)), { success: true, status: 201, body: "" });
    assert.equal(calls[0][1].method, "PUT");
    assert.equal(calls[0][1].headers.Authorization, "Bearer t");
    assert.deepEqual(await download("https://s/x", "", "", fake(200, "暗号")), { success: true, status: 200, body: "暗号" });
    assert.deepEqual(await download("https://s/x", "", "", fake(404)), { success: false, status: 404, error: "" });
    assert.deepEqual(await download("http://s/x", "", ""), { success: false, status: 0, error: "bad_url" });
    const broken = async () => { throw new Error("offline"); };
    assert.deepEqual(await download("https://s/x", "", "", broken), { success: false, status: 0, error: "network" });
});

test("ネイティブの乱数（base64）を決まった長さのバイト列にする", () => {
    const source = fromBase64Source(n => Buffer.alloc(n, 7).toString("base64"));
    assert.deepEqual(Array.from(source(3)), [7, 7, 7]);
    assert.throws(() => fromBase64Source(() => null)(4));
});

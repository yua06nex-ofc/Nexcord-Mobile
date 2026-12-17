/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { cleanMessage, clipForDisplay, parseDiscordLink, rawContentOf, sortObject, toPlain, toRawJson } from "../src/js/plugins/viewRaw/raw";

test("viewRaw: 関数・BigInt・輪・Map を JSON にできる形にする", () => {
    const loop: any = { name: "a", fn() { }, big: BigInt(5), date: new Date(0), map: new Map([["k", 1]]), list: [undefined, 1] };
    loop.self = loop;
    const shared = { x: 1 };
    loop.one = shared;
    loop.two = shared;
    const plain = toPlain(loop) as any;
    assert.equal(plain.fn, undefined);
    assert.equal(plain.big, "5");
    assert.equal(plain.date, "1970-01-01T00:00:00.000Z");
    assert.deepEqual(plain.map, { k: 1 });
    assert.deepEqual(plain.list, [null, 1]);
    assert.equal(plain.self, "[循環]");
    assert.deepEqual(plain.two, { x: 1 }, "同じものが 2 回出てくるのは輪ではない");
    assert.doesNotThrow(() => JSON.stringify(plain));
});

test("viewRaw: キーを並べ、機密のデータとメッセージを記録するプラグインの印を外す", () => {
    assert.deepEqual(Object.keys(sortObject({ b: 1, a: { d: 1, c: 2 } }, true)), ["a", "b"]);
    assert.deepEqual(Object.keys(sortObject({ b: 1, a: 1 }, false)), ["b", "a"]);

    const message = { id: "1", content: "hi", author: { id: "2", email: "a@b.c", phone: "1" }, deleted: true, editHistory: [], attachments: [{ id: "3", deleted: true }] };
    const clean = cleanMessage(message, true) as any;
    assert.equal(clean.author.email, undefined);
    assert.equal(clean.author.phone, undefined);
    assert.equal(clean.deleted, undefined);
    assert.equal(clean.editHistory, undefined);
    assert.equal(clean.attachments[0].deleted, undefined);
    assert.equal(message.author.email, "a@b.c", "元のメッセージは変えない");
    assert.equal((cleanMessage(message, false) as any).author.email, "a@b.c");

    assert.equal(toRawJson({ b: 1, a: 2 }, true), "{\n    \"a\": 2,\n    \"b\": 1\n}");
});

test("viewRaw: 生の内容（転送されたメッセージは転送元）", () => {
    assert.equal(rawContentOf({ content: "a" }), "a");
    assert.equal(rawContentOf({ content: "", messageSnapshots: [{ message: { content: "b" } }] }), "b");
    assert.equal(rawContentOf(null), "");
});

test("viewRaw: メッセージ・チャンネル・サーバーのリンクを読む", () => {
    const g = "123456789012345678", c = "223456789012345678", m = "323456789012345678";
    assert.deepEqual(parseDiscordLink(`https://discord.com/channels/${g}/${c}/${m}`), { guildId: g, channelId: c, messageId: m });
    assert.deepEqual(parseDiscordLink(`https://ptb.discordapp.com/channels/@me/${c}/${m}`), { guildId: null, channelId: c, messageId: m });
    assert.deepEqual(parseDiscordLink(`https://canary.discord.com/channels/${g}/${c}`), { guildId: g, channelId: c, messageId: null });
    assert.deepEqual(parseDiscordLink(`https://discord.com/channels/${g}`), { guildId: g, channelId: null, messageId: null });
    assert.deepEqual(parseDiscordLink(` ${c}-${m} `), { guildId: null, channelId: c, messageId: m });
    assert.equal(parseDiscordLink("https://example.com/channels/1/2"), null);
    assert.equal(parseDiscordLink("こんにちは"), null);
});

test("viewRaw: 長い文は画面に出す分だけ切る", () => {
    assert.deepEqual(clipForDisplay("abc", 5), { text: "abc", clipped: false });
    assert.deepEqual(clipForDisplay("abcdef", 3), { text: "abc", clipped: true });
});

/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import assert from "node:assert/strict";
import { afterEach, test } from "node:test";

import {
    addRowTransform, isMessageRow, mapContentNodes, messageRowsState, resetMessageRowsForTesting,
    resolveRowManager, rowGuildId, setRowField, transformRowsPayload, type NativeRow
} from "../src/js/api/messageRows";
import { setRegistryForTesting } from "../src/js/metro";
import FixImagesQuality from "../src/js/plugins/fixImagesQuality";
import MessageLatency from "../src/js/plugins/messageLatency";
import PlatformIndicators from "../src/js/plugins/platformIndicators";
import RoleColorEverywhere from "../src/js/plugins/roleColorEverywhere";
import ShowMeYourName from "../src/js/plugins/showMeYourName";

afterEach(() => {
    for (const plugin of [ShowMeYourName, RoleColorEverywhere, MessageLatency, FixImagesQuality, PlatformIndicators]) plugin.stop?.();
    resetMessageRowsForTesting();
    setRegistryForTesting(null);
});

/** Discord の RowManager の代わり。同じ行のデータを使い回すところもまねる */
function makeRowManager(cache: Map<string, any>) {
    return class RowManager {
        generate(input: any) {
            const id = input.message.id;
            if (!cache.has(id)) cache.set(id, { type: 1, message: { id, username: "名前", authorId: input.message.author.id, channelId: "c1", content: [] } });
            return { type: 1, message: cache.get(id).message };
        }
    };
}

function store(name: string, methods: Record<string, unknown>) {
    return { getName: () => name, ...methods };
}

function registry(exports: unknown[]) {
    setRegistryForTesting(new Map<unknown, any>(exports.map((e, i) => [i, { isInitialized: true, publicModule: { exports: e } }])));
}

test("setRowField: すでにある項目を、同じ型の値でだけ置き換える", () => {
    const target: Record<string, unknown> = { name: "a", color: 1, list: [], nothing: null };
    assert.equal(setRowField(target, "name", "b"), true);
    assert.equal(target.name, "b");
    assert.equal(setRowField(target, "name", 3), false);
    assert.equal(setRowField(target, "color", "#fff"), false);
    assert.equal(setRowField(target, "list", {}), false);
    assert.equal(setRowField(target, "missing", "x"), false);
    assert.equal("missing" in target, false);
    assert.equal(setRowField(target, "nothing", "x"), false);
    assert.equal(setRowField(target, "missing", "x", { allowMissing: true }), true);
    assert.equal(setRowField(target, "name", undefined), false);
    assert.equal(setRowField(Object.freeze({ name: "a" }), "name", "b"), false);
    assert.equal(setRowField(null, "name", "b"), false);
});

test("mapContentNodes: 元の木を変えずに写しを作る。変わらなければ同じ配列", () => {
    const mention = { type: "mention", userId: "1", content: [{ type: "text", content: "@a" }] };
    const nodes = [{ type: "text", content: "x" }, { type: "strong", content: [mention] }, { type: "list", items: [[{ ...mention, userId: "2" }]] }];
    const frozen = JSON.stringify(nodes);

    assert.equal(mapContentNodes(nodes, () => undefined), nodes);
    const mapped = mapContentNodes(nodes, node => node.type === "mention" ? { ...node, color: 5 } : undefined) as any[];
    assert.notEqual(mapped, nodes);
    assert.equal(mapped[0], nodes[0]);
    assert.equal(mapped[1].content[0].color, 5);
    assert.equal(mapped[2].items[0][0].color, 5);
    assert.equal(JSON.stringify(nodes), frozen);
    assert.equal(mapContentNodes("文字", () => undefined), "文字");
});

test("isMessageRow・resolveRowManager・rowGuildId", () => {
    class RowManager { generate() { } }
    assert.equal(isMessageRow({ type: 1, message: {} }), true);
    assert.equal(isMessageRow({ type: 2, message: {} }, { rowType: 1 }), true);
    assert.equal(isMessageRow({ type: 2, message: {} }), false);
    assert.equal(isMessageRow({ type: 1, message: [] }), false);
    assert.equal(isMessageRow(null), false);
    assert.equal(resolveRowManager(RowManager), RowManager);
    assert.equal(resolveRowManager({ default: RowManager }), RowManager);
    assert.equal(resolveRowManager({ RowManager }), RowManager);
    assert.equal(resolveRowManager({ generate() { } }), undefined);
    assert.equal(rowGuildId({ guildId: "g1" }), "g1");
    assert.equal(rowGuildId({}), undefined);
});

test("addRowTransform: RowManager.generate を見つけて変え、使い回された行でも重ならない", () => {
    const cache = new Map<string, any>();
    const RowManager = makeRowManager(cache);
    registry([{ default: RowManager }]);

    const off = addRowTransform(row => { setRowField(row.message, "username", row.message.username + "!"); }, { name: "テスト" });
    assert.equal(messageRowsState.via, "generate");
    assert.match(messageRowsState.targets[0], /RowManager/);

    const manager = new RowManager();
    const record = { id: "m1", author: { id: "u1" } };
    assert.equal(manager.generate({ rowType: 1, message: record }).message.username, "名前!");
    // 同じ行のデータがもう一度来ても「!!」にならない
    assert.equal(manager.generate({ rowType: 1, message: record }).message.username, "名前!");

    off();
    // 外したあとに作り直された行は、元に戻る
    assert.equal(manager.generate({ rowType: 1, message: record }).message.username, "名前");
});

test("addRowTransform: 順番（order）どおりに動き、エラーは外に出さない", () => {
    const cache = new Map<string, any>();
    const RowManager = makeRowManager(cache);
    registry([RowManager]);

    addRowTransform(row => { setRowField(row.message, "username", row.message.username + "B"); }, { order: 10 });
    addRowTransform(() => { throw new Error("こわれた"); }, { order: 5, name: "こわれた変換" });
    addRowTransform(row => { setRowField(row.message, "username", row.message.username + "A"); }, { order: -1 });

    const row = new RowManager().generate({ rowType: 1, message: { id: "m2", author: { id: "u1" } } });
    assert.equal(row.message.username, "名前AB");
    assert.equal(messageRowsState.errors, 1);
    assert.match(messageRowsState.lastError, /こわれた変換/);
});

test("addRowTransform: 見つかるまでは何もせず、状態に出す", () => {
    registry([{ unrelated: true }]);
    const off = addRowTransform(() => { });
    assert.match(messageRowsState.status, /探しています/);
    assert.equal(messageRowsState.via, "");
    off();
    assert.match(messageRowsState.status, /変換なし/);
});

test("transformRowsPayload: JSON の文字と { rows } のオブジェクトの両方に通す", () => {
    const rows = [{ type: 1, message: { id: "1", username: "a" } }, { type: 2, text: "今日" }];
    const apply = (row: NativeRow) => { row.message.username = "b"; return true; };

    const json = JSON.stringify(rows);
    const replaced = transformRowsPayload(json, apply) as string;
    assert.equal(JSON.parse(replaced)[0].message.username, "b");
    assert.equal(JSON.parse(replaced)[1].text, "今日");

    const payload = { rows: JSON.parse(json) };
    assert.equal(transformRowsPayload(payload, apply), payload);
    assert.equal(payload.rows[0].message.username, "b");

    const nested = { rows: json };
    transformRowsPayload(nested, apply);
    assert.equal(JSON.parse(nested.rows)[0].message.username, "b");

    assert.equal(transformRowsPayload("ただの文字", apply), "ただの文字");
    assert.equal(transformRowsPayload("[こわれた", apply), "[こわれた");
    assert.equal(transformRowsPayload(JSON.stringify([{ type: 2 }]), () => false), JSON.stringify([{ type: 2 }]));
});

test("updateRows：generate が見つからないときだけ代わりに使い、2 度通っても重ならない", () => {
    const received: unknown[] = [];
    const native = { updateRows(_ref: unknown, payload: unknown) { received.push(payload); } };
    const bridge = { updateRows(ref: unknown, payload: unknown) { native.updateRows(ref, payload); }, clearRows() { } };
    registry([bridge, { ...native, clearRows() { } }]);

    addRowTransform(row => { setRowField(row.message, "username", row.message.username + "!"); });
    assert.equal(messageRowsState.via, "updateRows");
    // ネイティブの手前の 2 つめの updateRows でも、もう一度は変えない
    bridge.updateRows("ref", JSON.stringify([{ type: 1, message: { id: "1", username: "a" } }]));
    assert.equal(JSON.parse(received[0] as string)[0].message.username, "a!");

    const payload = { rows: [{ type: 1, message: { id: "2", username: "b" } }] };
    bridge.updateRows("ref", payload);
    bridge.updateRows("ref", payload);
    assert.equal(payload.rows[0].message.username, "b!");
});

test("updateRows：generate を書き換えたあとは素通しする", () => {
    const received: unknown[] = [];
    const bridge = { updateRows(_ref: unknown, payload: unknown) { received.push(payload); }, clearRows() { } };
    class RowManager { generate() { return { type: 1, message: { username: "a" } }; } }
    registry([bridge, RowManager]);

    addRowTransform(row => { setRowField(row.message, "username", row.message.username + "!"); });
    assert.equal(messageRowsState.via, "generate");
    const json = JSON.stringify([{ type: 1, message: { id: "1", username: "a" } }]);
    bridge.updateRows("ref", json);
    assert.equal(received[0], json);
});

test("プラグインを通しで：名前・メンションの色・遅れ・画像・端末の印", () => {
    const cache = new Map<string, any>();
    class RowManager {
        generate(input: any) {
            const id = input.message.id;
            if (!cache.has(id)) {
                cache.set(id, {
                    id, username: "ニック", authorId: "u1", channelId: "c1", guildId: "g1", timestamp: "12:34", textColor: 0xffdbdee1,
                    content: [{ type: "mention", userId: "u2", content: [{ type: "text", content: "@ふたり" }] }],
                    referencedMessage: { message: { username: "@ふたり", authorId: "u2", content: [] } },
                    attachments: [{ url: "https://media.discordapp.net/attachments/1/2/a.png?ex=1&is=2&hm=3&width=300&height=200", width: 1200, height: 800, filename: "a.png" }]
                });
            }
            return { type: 1, message: cache.get(id) };
        }
    }
    registry([
        RowManager,
        store("UserStore", {
            getUser: (id: string) => ({ u1: { username: "ichiro", globalName: "いちろう" }, u2: { username: "jiro", globalName: "じろう" } } as any)[id],
            getCurrentUser: () => ({ id: "me" })
        }),
        store("GuildMemberStore", { getMember: (_g: string, id: string) => ({ u1: { nick: "ニック", colorString: "#ff0000" }, u2: { nick: "ふたり", colorString: "#00ff00" } } as any)[id] }),
        store("RelationshipStore", { getNickname: () => null }),
        store("PresenceStore", { getClientStatus: (id: string) => id === "u1" ? { mobile: "online", desktop: "idle" } : undefined }),
        store("GuildStore", { getGuild: () => ({ features: new Set() }) })
    ]);

    for (const plugin of [ShowMeYourName, RoleColorEverywhere, MessageLatency, FixImagesQuality, PlatformIndicators]) plugin.start?.();

    // nonce の 3 秒あとに届いたメッセージ（ID の時刻の部分だけ 3000 ミリ秒ずらす）
    const nonce = String(1000000 * 4194304);
    const id = String((1000000 + 3000) * 4194304);
    const row = new RowManager().generate({ rowType: 1, message: { id, nonce, author: { id: "u1", bot: false } } });
    const message = row.message;

    assert.equal(message.username, "ニック [いちろう] (@ichiro) 🖥️📱");
    assert.equal(message.content[0].content[0].content, "@ふたり [じろう] (@jiro)");
    assert.equal(message.content[0].roleColor, 0x00ff00);
    assert.equal(message.content[0].colorString, "#00ff00");
    assert.equal(message.referencedMessage.message.username, "@ふたり [じろう] (@jiro)");
    assert.equal(message.timestamp, "12:34 ⏱3秒遅れ");
    assert.equal(message.attachments[0].url, "https://media.discordapp.net/attachments/1/2/a.png?ex=1&is=2&hm=3&animated=true");
    assert.equal(message.textColor, 0xffdbdee1);

    // 同じ行のデータが使い回されても、重ならない
    const again = new RowManager().generate({ rowType: 1, message: { id, nonce, author: { id: "u1", bot: false } } });
    assert.equal(again.message.username, "ニック [いちろう] (@ichiro) 🖥️📱");
    assert.equal(again.message.timestamp, "12:34 ⏱3秒遅れ");

    // 止めると、次に作られた行は元に戻る
    for (const plugin of [ShowMeYourName, RoleColorEverywhere, MessageLatency, FixImagesQuality, PlatformIndicators]) plugin.stop?.();
    const restored = new RowManager().generate({ rowType: 1, message: { id, nonce, author: { id: "u1", bot: false } } });
    assert.equal(restored.message.username, "ニック");
    assert.equal(restored.message.timestamp, "12:34");
    assert.equal(restored.message.content[0].content[0].content, "@ふたり");
    assert.equal(restored.message.content[0].roleColor, undefined);
    assert.equal(restored.message.attachments[0].url.includes("width=300"), true);
});

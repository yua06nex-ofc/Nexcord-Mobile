/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// Nexcord ストアの棚と、設定の文字の欄の保存の形

import assert from "node:assert/strict";
import { test } from "node:test";

import type { PluginDef } from "../src/js/api/plugins";
import { buildShelves } from "../src/js/ui/storeShelves";

const fake = (name: string, description = ""): PluginDef => ({ name, description });

test("ストアの棚：iOS にあるものはプラグイン、ないものは準備中、棚にないものはそのほか", () => {
    const shelves = buildShelves([fake("MireiAI", "AI"), fake("ClearURLs"), fake("Unindent")]);
    const nexcord = shelves.find(s => s.id === "nexcord")!;
    assert.deepEqual(nexcord.items.slice(0, 3).map(i => `${i.name}:${i.kind}`), ["MireiAI:plugin", "NexcordTheme:builtIn", "NexcordShield:soon"]);
    assert.equal(shelves.find(s => s.id === "privacy")!.items[0].kind, "plugin");
    assert.deepEqual(shelves.find(s => s.id === "others")!.items.map(i => i.name), ["Unindent"]);
});

test("ストアの検索は名前と説明で絞る", () => {
    const shelves = buildShelves([fake("MireiAI", "要約と翻訳")], "翻訳");
    assert.deepEqual(shelves.map(s => s.id), ["nexcord"]);
    assert.deepEqual(shelves[0].items.map(i => i.name), ["MireiAI"]);
    assert.equal(buildShelves([], "zzz").length, 0);
});

test("API キーは前後の空白を取って保存し、数は範囲に収める", async () => {
    const { parseOptionText } = await import("../src/js/ui/PluginOptions");
    assert.equal(parseOptionText({ type: "string", secret: true, label: "", default: "" }, "  nvapi-abc \n"), "nvapi-abc");
    assert.equal(parseOptionText({ type: "string", label: "", default: "" }, " a "), " a ");
    assert.equal(parseOptionText({ type: "number", min: 10, max: 150, label: "", default: 50 }, "999"), 150);
    assert.equal(parseOptionText({ type: "number", label: "", default: 50 }, "abc"), undefined);
});

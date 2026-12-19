/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// アイコンの PNG の予備（react-native-svg がないときに使う）。

import assert from "node:assert/strict";
import { test } from "node:test";

import { absolutePath, ICON_IMAGE_ITEMS, iconSourceHash } from "../scripts/icons/items";
import { ICON_IMAGES, ICON_SOURCE_HASH } from "../src/js/ui/iconImages";
import { hasIconImage } from "../src/js/ui/iconImageNames";
import { ICON_DEFS, iconImageUri } from "../src/js/ui/icons";

test("アイコンの定義を変えたら、PNG を作り直してある（npx tsx scripts/icons/build.mts）", () => {
    assert.equal(ICON_SOURCE_HASH, iconSourceHash());
    assert.deepEqual(Object.keys(ICON_IMAGES).sort(), ICON_IMAGE_ITEMS.map(i => i.key).sort());
});

test("どのアイコンにも PNG があり、72px の PNG になっている（フォルダの絵は除く）", () => {
    assert.ok(!hasIconImage("folderGame") && !hasIconImage("autoMentions") && hasIconImage("tabServers") && hasIconImage("folder"));
    for (const name of Object.keys(ICON_DEFS).filter(hasIconImage)) {
        const data = Buffer.from(ICON_IMAGES[name], "base64");
        assert.equal(data.subarray(1, 4).toString(), "PNG", name);
        assert.equal(data.readUInt32BE(16), 72, `${name} の幅`);
        assert.equal(data.readUInt32BE(20), 72, `${name} の高さ`);
        // 空の絵（何も描かれていない PNG はとても小さい）でない
        assert.ok(data.length > 200, `${name} が空`);
    }
});

test("塗り・太い線の版を選ぶ", () => {
    assert.equal(iconImageUri("theme", { active: true }), `data:image/png;base64,${ICON_IMAGES["theme@active"]}`);
    assert.equal(iconImageUri("search", { active: true }), `data:image/png;base64,${ICON_IMAGES.search}`, "塗りの版がなければ線の版");
    assert.equal(iconImageUri("close", { bold: true }), `data:image/png;base64,${ICON_IMAGES["close@bold"]}`);
    assert.equal(iconImageUri("photo", { bold: true }), `data:image/png;base64,${ICON_IMAGES.photo}`);
    assert.equal(iconImageUri("ないアイコン"), undefined);
});

test("パスを絶対座標に直す（Z のあとの相対の m は、図形の始まりから数える）", () => {
    assert.equal(absolutePath("M5.5 4h10Z m-.4 5v1.7H18.9V9Z"), "M5.5 4 H15.5 Z M5.1 9 V10.7 H18.9 V9 Z");
    assert.equal(absolutePath("M15.2 15.2 20 20"), "M15.2 15.2 L20 20");
    assert.equal(absolutePath("M10.6 4.6a6 6 0 1 1 0 12"), "M10.6 4.6 A6 6 0 1 1 10.6 16.6");
    assert.equal(absolutePath("M2 2c1 1 2 2 3 3s1 1 2 2"), "M2 2 C3 3 4 4 5 5 S6 6 7 7");
});

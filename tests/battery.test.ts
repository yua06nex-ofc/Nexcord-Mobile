/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// 軽量モード（電池）：節電の決まり、電池の表示、真っ黒の背景

import assert from "node:assert/strict";
import { test } from "node:test";

import { batteryLabel, chargeLabel, FRAME_CAP, frameCapLine, isOledBlack, oledPatch, savedTheme, shouldTrimNow, thermalLabel, TRIM_GAP_MS } from "../src/js/plugins/nexcordLite/battery";
import { DECOR_MS, decorBudget, deviceStrained, onPowerChange, powerInfoFrom, resetPowerForTesting, setAppActive, setPowerInfo, setPowerSaver, shouldPauseWork } from "../src/js/power";

test("節電していなければ、飾りの動きも定期的な処理も止めない", () => {
    resetPowerForTesting();
    assert.equal(decorBudget(), null);
    setAppActive(false);
    setPowerInfo({ lowPower: true });
    assert.equal(decorBudget(), null);
    assert.equal(shouldPauseWork(), false);
});

test("節電中は、飾りの動きを数秒だけにし、裏・低電力モード・熱いときは止める", () => {
    resetPowerForTesting();
    let changes = 0;
    onPowerChange(() => changes++);
    setPowerSaver({ saver: true });
    assert.equal(decorBudget(), DECOR_MS);
    assert.equal(shouldPauseWork(), false, "前にいて、元気なときは休まない");

    setAppActive(false);
    assert.equal(decorBudget(), 0);
    assert.equal(shouldPauseWork(), true);
    setAppActive(true);

    setPowerInfo({ lowPower: true });
    assert.equal(decorBudget(), 0);
    assert.equal(shouldPauseWork(), true);
    setPowerInfo({ thermal: "serious" });
    assert.equal(deviceStrained(), true);
    setPowerInfo({ thermal: "fair" });
    assert.equal(deviceStrained(), false);
    assert.equal(decorBudget(), DECOR_MS);

    setPowerSaver({ saver: true, restDecor: false, pauseWork: false });
    setAppActive(false);
    assert.equal(decorBudget(), null, "飾りを休ませない設定なら止めない");
    assert.equal(shouldPauseWork(), false, "処理を休む設定でなければ休まない");
    assert.ok(changes >= 6, "変わるたびに知らせる");
    resetPowerForTesting();
});

test("tweak の電池の返事は、おかしな値を捨てて読む", () => {
    assert.deepEqual(powerInfoFrom({ ok: true, level: 0.82, state: "charging", lowPower: false, thermal: "nominal", screenMax: 120 }),
        { level: 0.82, state: "charging", lowPower: false, thermal: "nominal" });
    assert.deepEqual(powerInfoFrom({ level: -1, state: "boiling", lowPower: "yes", thermal: 3 }), {});
    assert.deepEqual(powerInfoFrom(null), {});
});

test("電池の表示", () => {
    assert.equal(batteryLabel({ level: 0.825 }), "83%");
    assert.equal(batteryLabel({}), "－");
    assert.equal(chargeLabel({ state: "charging" }), "充電中");
    assert.equal(chargeLabel({ state: "unplugged" }), "電池で動作");
    assert.equal(chargeLabel({}), "分からない");
    assert.equal(thermalLabel({ thermal: "critical" }), "とても熱い");
});

test("画面の書き換えの上限の表示", () => {
    assert.equal(FRAME_CAP, 60);
    assert.match(frameCapLine({ supported: true, enabled: false }), /オフ/);
    assert.match(frameCapLine({ supported: false, enabled: true }), /新しい IPA/);
    assert.match(frameCapLine({ supported: true, enabled: true, screenMax: 60, cap: 60 }), /もともと 1 秒 60 回まで/);
    assert.equal(frameCapLine({ supported: true, enabled: true, screenMax: 120, cap: 60 }), "1 秒 60 回まで（この iPhone は 120 回まで出せます）");
});

test("裏に回ったときにメモリを返すのは、15 分に 1 回まで", () => {
    const now = 100 * 60_000;
    assert.equal(shouldTrimNow(now, 0), true);
    assert.equal(shouldTrimNow(now, now - 60_000), false);
    assert.equal(shouldTrimNow(now, now - TRIM_GAP_MS), true);
});

test("真っ黒の背景にして、前のテーマに戻せる", () => {
    const theme = { preset: "sakura", customBase: "#0f1530", gradient: true, activeImage: "a.jpg" };
    assert.equal(isOledBlack(theme), false);
    const { patch, saved } = oledPatch(theme);
    const black = { ...theme, ...patch };
    assert.equal(isOledBlack(black), true);
    assert.deepEqual(savedTheme(saved), { preset: "sakura", customBase: "#0f1530", gradient: true, activeImage: "a.jpg" });
    assert.equal(savedTheme({ preset: 1 }), null);
    assert.equal(isOledBlack({ ...black, customBase: "#000001" }), false);
});

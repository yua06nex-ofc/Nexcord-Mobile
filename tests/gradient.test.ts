/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// Discord のグラデーションテーマ（client_themes）に似せた偽のモジュールで、
// Nexcord のグラデーションが「Aurora」のプリセットを書き換えて切り替えるかを確かめる。先に `npm run build` が必要。

import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import vm from "node:vm";

import { clearColor, clearGroundPlate, clearGroundProps, colorAt, gradientColorsFor, gradientContextColors, GRADIENT_DEFAULTS, isThemeGradientColors, photoBehind, photoFromRendered, photoGradientColors, photoStandIn, readColor, resample, rewritePreset, setPhotoStandIn, underlayPhoto, wrapNativeGround } from "../src/js/theme/gradient";
import { panelVeil, photoPlacement, usableOffset } from "../src/js/ui/ThemeBackground";
import { setUIForTesting } from "../src/js/ui/react";
import { TOKEN_MAP, toDiscordColor } from "../src/js/theme/colors";

const DIST = new URL("../dist/nexcord.js", import.meta.url);

const FAKE_DISCORD = `
(function (global) {
    var modules = new Map();
    global.__d = function (factory, id, deps) { if (!modules.has(id)) modules.set(id, { factory: factory, deps: deps, isInitialized: false, publicModule: { exports: {} } }); };
    global.__r = function (id) {
        var m = modules.get(id);
        if (m.isInitialized) return m.publicModule.exports;
        m.isInitialized = true;
        m.factory(global, global.__r, null, null, m.publicModule, m.publicModule.exports, m.deps);
        return m.publicModule.exports;
    };
})(globalThis);
globalThis.dispatched = [];
__d(function (g, r, i, a, module, exports) { exports.fileFinishedImporting = function () {}; }, 10, []);
__d(function (g, r, i, a, module, exports) {
    var key = Symbol("semanticColor");
    exports.SemanticColor = {};
    // 本物と同じく、プリセットの色の名前は生の色の表から直接読まれる
    exports.RawColor = { BG_GRADIENT_AURORA_1: "#062053", BG_GRADIENT_AURORA_2: "#191a60", BG_GRADIENT_AURORA_3: "#13929a", BG_GRADIENT_AURORA_4: "#218573", BG_GRADIENT_AURORA_5: "#1b2e66", BRAND_500: "#5865f2" };
    exports.tokenFor = function (name) { var t = {}; t[key] = name; return t; };
    // 返す色は globalThis.nextColor で変えられる（写真のときのグラデーションの地の色を試す）
    exports.default = { internal: { resolveSemanticColor: function () { return globalThis.nextColor || "#111111"; } } };
    r(10).fileFinishedImporting("../discord_common/js/packages/tokens/native.tsx");
}, 20, [10]);
__d(function (g, r, i, a, module, exports) {
    var aurora = { type: "backgroundGradientPreset", id: 12, theme: "darker", angle: 169.5, midpointPercentage: 20,
        colors: [5, 4, 3, 2, 1].map(function (n, i) { return { token: "BG_GRADIENT_AURORA_" + n, stop: i * 25 }; }) };
    var other = { type: "backgroundGradientPreset", id: 8, theme: "darker", angle: 141, colors: [{ token: "BG_GRADIENT_SUNSET_1", stop: 0 }] };
    exports.BACKGROUND_GRADIENT_PRESETS_MOBILE = [other, aurora];
    r(10).fileFinishedImporting("modules/client_themes/ClientThemesConstants.tsx");
}, 30, [10]);
__d(function (g, r, i, a, module, exports) {
    // 本物の Discord のように、切り替えの操作で Store の中身が変わり、RESET_FOR_TEST で元に戻る
    exports.dispatch = function (action) {
        globalThis.dispatched.push(action);
        var store = r(50).default;
        if (action.type === "UPDATE_BACKGROUND_GRADIENT_PRESET") store.current = action.presetId == null ? null : { id: action.presetId };
        if (action.type === "RESET_FOR_TEST") store.current = { id: 8 };
    };
    exports.subscribe = function () {};
    exports.unsubscribe = function () {};
    exports._actionHandlers = {};
}, 40, [50]);
__d(function (g, r, i, a, module, exports) {
    exports.default = { current: null, gradientPreset: function () { return this.current; }, getLinearGradient: function () { return { colors: ["#000000", "#010101"], angle: 10 }; } };
    r(10).fileFinishedImporting("modules/client_themes/ClientThemesBackgroundStore.tsx");
}, 50, [10]);
__d(function (g, r, i, a, module, exports) {
    exports.getGradientHexColors = function () { return ["#000000", "#010101", "#020202", "#030303"]; };
    exports.getGradientAngle = function () { return 169; };
    exports.colorToHex = function (c) { return "#123456"; };
    r(10).fileFinishedImporting("modules/client_themes/native/ClientThemesUtils.tsx");
}, 60, [10]);
__d(function (g, r, i, a, module, exports) {
    // スクショのあとのように、Discord が背景のグラデーションを無しにした状態
    exports.default = function useColorThemeBackground() { return null; };
    r(10).fileFinishedImporting("modules/client_themes/native/useColorThemeBackground.tsx");
}, 70, [10]);
__d(function (g, r, i, a, module, exports) {
    // グラデーションを描く部品（本物は LinearGradient を描く）
    exports.default = function ThemedGradient(props) { return { type: "LinearGradient", props: props }; };
    r(10).fileFinishedImporting("modules/client_themes/native/ThemedGradient.tsx");
}, 90, [10]);
__d(function (g, r, i, a, module, exports) {
    exports.default = { $$typeof: Symbol.for("react.memo"), type: function ScreenAlignedThemedGradient(props) { return { type: "Aligned", props: props }; } };
    r(10).fileFinishedImporting("modules/channel_list_v2/native/ScreenAlignedThemedGradient.tsx");
}, 91, [10]);
__d(function (g, r, i, a, module, exports) {
    exports.currentState = "active";
    exports.addEventListener = function (type, fn) { globalThis.appStateListener = fn; return { remove: function () {} }; };
}, 80, []);
__d(function (g, r, i, a, module, exports) {
    // グラデーションを描く土台（react-native-linear-gradient のようなクラスの部品）
    function LinearGradient(props) { this.props = props; }
    LinearGradient.prototype.render = function () { return { type: "RNLinearGradient", props: this.props }; };
    exports.default = LinearGradient;
}, 92, []);
__d(function (g, r, i, a, module, exports) {
    // チャットの地を描く部品
    exports.default = function MainTabsBackgroundChat(props) { return { type: "View", props: { style: { flex: 1, backgroundColor: "#222222" }, children: "地" } }; };
    r(10).fileFinishedImporting("modules/main_tabs_v2/native/panels/MainTabsBackgroundChat.tsx");
}, 93, [10]);
__d(function (g, r, i, a, module, exports) {
    // グラデーションの端の色（入力欄のまわりの帯など）
    exports.useGradientBottom = function () { return "#271c33"; };
    exports.useGradientTop = function () { return { backgroundColor: "#33272c", other: 1 }; };
    r(10).fileFinishedImporting("modules/client_themes/native/ClientThemesOverrides.tsx");
}, 94, [10]);
__d(function (g, r, i, a, module, exports) {
    // メッセージの一覧（本物は、ネイティブの DCDChat を描く）
    exports.default = { $$typeof: Symbol.for("react.memo"), type: function ChatView(props) { return { type: "DCDChat", props: { style: { flex: 1, backgroundColor: "#080808" }, channelId: props.channelId } }; } };
    exports.useChatViewThing = function () { return 1; };
    r(10).fileFinishedImporting("modules/chat/native/ChatView.tsx");
}, 95, [10]);
__r(20); __r(30); __r(50); __r(40); __r(60); __r(70); __r(80); __r(90); __r(91); __r(92); __r(93); __r(94); __r(95);
`;

function boot(theme: Record<string, unknown>) {
    const saved: Record<string, string> = { "nexcord.settings": JSON.stringify({ plugins: {}, theme }) };
    const ctx: Record<string, any> = {
        console: { info() { }, warn() { }, error() { }, log() { } },
        setTimeout: (fn: () => void) => fn(),
        __turboModuleProxy: (name: string) => name === "SettingsManager"
            ? { getConstants: () => ({ settings: saved }), setValues: (v: Record<string, string>) => Object.assign(saved, v) }
            : null
    };
    ctx.globalThis = ctx;
    vm.createContext(ctx);
    vm.runInContext(readFileSync(DIST, "utf8"), ctx);
    vm.runInContext(FAKE_DISCORD, ctx);
    return { ctx, tokens: vm.runInContext("__r(20)", ctx), constants: vm.runInContext("__r(30)", ctx) };
}

const skip = !existsSync(DIST) && "dist/nexcord.js がありません";

test("グラデーションの色はプリセットと自分の色から選ばれる", () => {
    assert.deepEqual(gradientColorsFor({ ...GRADIENT_DEFAULTS, gradientPreset: "sunset" }), ["#ffb15a", "#ff5e8a", "#8a4dff"]);
    assert.deepEqual(gradientColorsFor({ ...GRADIENT_DEFAULTS, gradientPreset: "custom", gradientCustom: ["#000000", "", "#ffffff"] }), ["#000000", "#ffffff"]);
    assert.deepEqual(gradientColorsFor({ ...GRADIENT_DEFAULTS, gradientPreset: "custom", gradientCustom: ["#000000"] }), ["#38c8f0", "#a66bff"], "1 色だけなら既定に戻す");
});

test("Nexcord の色を Discord の数にそろえる", () => {
    assert.equal(colorAt(["#000000", "#ffffff"], 50), "#808080");
    assert.deepEqual(resample(["#000000", "#ffffff"], 3), ["#000000", "#808080", "#ffffff"]);
    assert.deepEqual(resample(["#000000", "#808080", "#ffffff"], 2), ["#000000", "#ffffff"]);
});

test("テーマ情報の色の組を、Discord と同じ暗さで作る", () => {
    const c = gradientContextColors(["#ffc2dd", "#ff8fb8", "#c38bff"], 135);
    assert.equal(c["gradient.primary"], "#ffc2dd");
    assert.equal(c["gradient.secondary"], "#c38bff");
    assert.equal(c["gradient.start"], "#33272c", "黒に 80% 寄せる（Discord の #062053 → #010611 と同じ）");
    assert.equal(c["gradient.top"], c["gradient.end"], "135 度は下向きなので、上に終わりの色");
    assert.equal(gradientContextColors(["#000000", "#ffffff"], 0)["gradient.top"], "#000000");
});

test("借りたプリセットは色の数・向き・区切りを書き換える", () => {
    const preset = { id: 1, angle: 10, colors: [3, 2, 1].map(n => ({ token: `BG_GRADIENT_AURORA_${n}`, stop: 0 })) };
    rewritePreset(preset, ["#111111", "#222222"], 90);
    assert.deepEqual(preset.colors, [{ token: "BG_GRADIENT_AURORA_1", stop: 0 }, { token: "BG_GRADIENT_AURORA_2", stop: 100 }]);
    assert.equal(preset.angle, 90);
});

test("オンにすると Aurora を書き換えて、Discord に切り替えを流す", { skip }, () => {
    const { ctx, tokens, constants } = boot({ preset: "nexcord", gradient: true, gradientPreset: "sunset", gradientAngle: 45 });
    const aurora = constants.BACKGROUND_GRADIENT_PRESETS_MOBILE[1];
    assert.equal(aurora.angle, 45);
    assert.equal(aurora.colors.length, 3);
    assert.equal(JSON.stringify(ctx.dispatched.map((a: any) => [a.type, a.presetId])), JSON.stringify([["UPDATE_BACKGROUND_GRADIENT_PRESET", 12]]));

    const store = vm.runInContext("__r(50).default", ctx);
    const dispatcher = vm.runInContext("__r(40)", ctx);
    assert.equal(store.gradientPreset().id, 12, "流したプリセットが使われている");

    // ① 戻す操作は、流れる前に書き換える
    dispatcher.dispatch({ type: "UPDATE_BACKGROUND_GRADIENT_PRESET", presetId: 8 });
    assert.equal(ctx.dispatched.at(-1).presetId, 12);
    assert.equal(store.current.id, 12);

    // ② ほかの操作で戻されたら、すぐ流し直す
    dispatcher.dispatch({ type: "RESET_FOR_TEST" });
    assert.equal(store.current.id, 12, "戻されてもすぐ元に戻す");
    assert.equal(JSON.stringify(store.getLinearGradient()), JSON.stringify({ colors: ["#ffb15a", "#8a4dff"], angle: 45 }));
    const utils = vm.runInContext("__r(60)", ctx);
    assert.equal(utils.getGradientHexColors().length, 4);
    assert.equal(utils.getGradientHexColors()[0], "#ffb15a");
    assert.equal(utils.getGradientAngle(), 45);
    assert.equal(utils.colorToHex("x"), "#123456", "色の変換そのものは変えない");

    // 生の色の表の Aurora の色も Nexcord の色になる（色の数より多い名前は最後の色）
    assert.equal(tokens.RawColor.BG_GRADIENT_AURORA_1, "#ffb15a");
    assert.equal(tokens.RawColor.BG_GRADIENT_AURORA_3, "#8a4dff");
    assert.equal(tokens.RawColor.BG_GRADIENT_AURORA_5, "#8a4dff");
    assert.equal(tokens.RawColor.BRAND_500, "#6f86ff");

    // Discord が背景のグラデーションを無しにしても、借りたプリセットを返す
    assert.equal(vm.runInContext("__r(70).default()", ctx).id, 12);

    // アプリが前に戻ったら流し直す
    const before = ctx.dispatched.length;
    ctx.appStateListener("background");
    ctx.appStateListener("active");
    assert.equal(ctx.dispatched.length, before + 1);
    assert.equal(ctx.dispatched.at(-1).presetId, 12);
    // アカウントの設定の同期のあとも流し直す
    dispatcher.dispatch({ type: "USER_SETTINGS_PROTO_UPDATE" });
    assert.equal(ctx.dispatched.at(-1).type, "UPDATE_BACKGROUND_GRADIENT_PRESET");

    const resolve = (name: string, context: unknown) => tokens.default.internal.resolveSemanticColor("darker", tokens.tokenFor(name), context);
    assert.equal(resolve("BG_GRADIENT_AURORA_2", {}), "#ff5e8a");
    assert.equal(resolve("BACKGROUND_BASE_LOW", { gradient: { id: 12 } }), "#111111", "グラデーション中は背景を透かす");
    assert.equal(resolve("BRAND_500", { gradient: { id: 12 } }), "#6f86ff", "アクセントの色は変える");
    assert.equal(resolve("BACKGROUND_BASE_LOW", { gradient: null }), "#0f1530");

    // テーマ情報の中のグラデーションの色（Discord の計算済みの値）を書き換える
    const context = { gradient: { theme: "dark", colors: { "gradient.start": "#010611", "gradient.primary": "#062053", "gradient.secondary": "#13929a", other: "#ffffff" } } };
    resolve("TEXT_NORMAL", context);
    assert.equal(context.gradient.colors["gradient.primary"], "#ffb15a");
    assert.equal(context.gradient.colors["gradient.secondary"], "#8a4dff");
    assert.equal(context.gradient.colors.other, "#ffffff", "知らない色はそのまま");
    const frozen = { gradient: Object.freeze({ theme: "dark", colors: Object.freeze({ "gradient.primary": "#062053" }) }) };
    resolve("TEXT_NORMAL", frozen);
    assert.equal(frozen.gradient.colors["gradient.primary"], "#ffb15a", "凍っていたら作り直して差し替える");
});

test("写真のときは、Discord にはグラデーションと見せて地を透かし、グラデーションの絵だけを透明な箱にする", { skip }, () => {
    const { ctx, tokens } = boot({ preset: "sakura", gradient: false, images: ["nexcord-local:a.jpg"], activeImage: "nexcord-local:a.jpg", panelOpacity: 60 });
    // Discord にはグラデーション（借りた Aurora）を使っていると見せる（v0.0.35 までは止めていたので、DM の地が灰色になった）
    assert.equal(JSON.stringify(ctx.dispatched.map((a: any) => [a.type, a.presetId])), JSON.stringify([["UPDATE_BACKGROUND_GRADIENT_PRESET", 12]]));
    const store = vm.runInContext("__r(50).default", ctx);
    assert.equal(store.gradientPreset().id, 12);
    assert.equal(vm.runInContext("__r(70).default()", ctx).id, 12, "背景のグラデーションがある形にする");

    // グラデーションを描く部品は、写真を敷いた箱になる（ここには React がないので中身そのもの）
    const themed = vm.runInContext("__r(90).default", ctx);
    assert.equal(themed({ style: { flex: 1 }, children: "中身" }), "中身");
    const aligned = vm.runInContext("__r(91).default", ctx);
    assert.equal(aligned.type({ children: "一覧" }), "一覧", "memo の中の部品も");
    assert.equal(themed({}), null);
    // 写真の名前が受け付けない形なら、写真とはみなさない（色の側と同じ判断）
    const bad = boot({ preset: "sakura", gradient: false, images: ["local:a.jpg"], activeImage: "local:a.jpg" });
    assert.equal(bad.ctx.dispatched.length, 0);

    // 地の色は Discord のグラデーション中のもの（透かす）、アクセントは Nexcord の色
    const resolve = (name: string, context: unknown) => tokens.default.internal.resolveSemanticColor("darker", tokens.tokenFor(name), context);
    assert.equal(resolve("BACKGROUND_BASE_LOW", { gradient: { id: 12 } }), "#111111", "グラデーション中は Discord の透かした地");
    assert.match(resolve("BACKGROUND_BASE_LOW", { gradient: null }), /^#[0-9a-f]{8}$/, "それ以外は半透明の地");
    // グラデーションの色は、さくらの地の色に近い暗い色（絵は消すが、Discord はこの色から見出しなどの地を作る）
    assert.equal(tokens.RawColor.BG_GRADIENT_AURORA_2, "#2a1720");
});

test("写真＋グラデーション：重ねるグラデーションの色を Discord にも渡し、絵は透明な箱にする（重ねる絵は Nexcord が描く）", { skip }, () => {
    const { ctx, tokens } = boot({ preset: "sakura", gradient: true, gradientPreset: "sunset", gradientAngle: 45, gradientOverlay: 40, images: ["nexcord-local:a.jpg"], activeImage: "nexcord-local:a.jpg" });
    assert.equal(ctx.dispatched.at(-1).presetId, 12);
    assert.equal(tokens.RawColor.BG_GRADIENT_AURORA_1, "#ffb15a", "サンセットの色");
    const themed = vm.runInContext("__r(90).default", ctx);
    assert.equal(themed({ children: "中身" }), "中身");
    // 重ねる濃さが 0 なら写真だけ（さくらの地の色）
    const plain = boot({ preset: "sakura", gradient: true, gradientPreset: "sunset", gradientOverlay: 0, images: ["nexcord-local:a.jpg"], activeImage: "nexcord-local:a.jpg" });
    assert.equal(plain.tokens.RawColor.BG_GRADIENT_AURORA_2, "#2a1720");
});

test("チャットの色：メンションの行・入力欄・リアクションをアクセントにし、「Discord のまま」なら変えない", { skip }, () => {
    const glass = boot({ preset: "sakura", gradient: false });
    const resolve = (t: any, name: string, context?: unknown) => t.default.internal.resolveSemanticColor("darker", t.tokenFor(name), context);
    assert.match(resolve(glass.tokens, "MESSAGE_MENTIONED_BACKGROUND_DEFAULT"), /^#[0-9a-f]{8}$/);
    assert.match(resolve(glass.tokens, "MOBILE_CHATINPUT_BORDER_ACTIVE", { gradient: { id: 12 } }), /^#[0-9a-f]{8}$/, "グラデーション中も替える");
    assert.equal(resolve(glass.tokens, "REACTION_TEXT_REACTED_DEFAULT").length, 7);
    const off = boot({ preset: "sakura", gradient: false, chatStyle: "discord" });
    assert.equal(resolve(off.tokens, "MESSAGE_MENTIONED_BACKGROUND_DEFAULT"), "#111111", "Discord のまま");
    assert.notEqual(resolve(off.tokens, "BACKGROUND_BASE_LOW"), "#111111", "地の色はテーマのまま");
    const wrong = boot({ preset: "sakura", gradient: false, chatStyle: "へん" });
    assert.match(resolve(wrong.tokens, "MESSAGE_MENTIONED_BACKGROUND_DEFAULT"), /^#[0-9a-f]{8}$/, "知らない値はガラス");
});

test("グラデーションのときは、グラデーションの部品をそのまま描く", { skip }, () => {
    const { ctx } = boot({ preset: "nexcord", gradient: true, gradientPreset: "sunset" });
    const themed = vm.runInContext("__r(90).default", ctx);
    assert.equal(themed({ children: "中身" }).type, "LinearGradient");
});

test("オフにすると、前に入れていたグラデーションを Discord の既定に戻す", { skip }, () => {
    const { ctx } = boot({ gradient: false });
    assert.equal(ctx.dispatched.length, 0, "入れていなければ何もしない");
    const saved: Record<string, string> = { "nexcord.settings": JSON.stringify({ plugins: {}, theme: { gradient: false }, gradientApplied: true }) };
    const ctx2: Record<string, any> = {
        console: { info() { }, warn() { }, error() { }, log() { } },
        setTimeout: (fn: () => void) => fn(),
        __turboModuleProxy: (name: string) => name === "SettingsManager" ? { getConstants: () => ({ settings: saved }), setValues: (v: Record<string, string>) => Object.assign(saved, v) } : null
    };
    ctx2.globalThis = ctx2;
    vm.createContext(ctx2);
    vm.runInContext(readFileSync(DIST, "utf8"), ctx2);
    vm.runInContext(FAKE_DISCORD, ctx2);
    assert.equal(JSON.stringify(ctx2.dispatched.map((a: any) => a.presetId)), "[null]");
    assert.equal(JSON.parse(saved["nexcord.settings"]).gradientApplied, false);
});

/** Discord 357.1 の ColorUtils の hexWithOpacity と同じ読み方（16 進でなければ投げる） */
function discordHexWithOpacity(color: string, value: number) {
    if (color.length === 7) return color + (value * 255 | 0).toString(16).padStart(2, "0").toUpperCase();
    const hex = color.charAt(0) === "#" ? color.slice(1) : color;
    if (![3, 4, 6, 8].includes(hex.length) || !/^[0-9a-f]+$/i.test(hex)) throw new Error("Invalid hex color format");
    return "#" + hex;
}

test("Discord に渡す色は 16 進にそろえる（半透明は #rrggbbaa）", () => {
    assert.equal(toDiscordColor("#1A2B3C"), "#1a2b3c");
    assert.equal(toDiscordColor("rgba(10, 20, 30, 0.5)"), "#0a141e80");
    assert.equal(toDiscordColor("rgb(255,255,255)"), "#ffffff");
    assert.equal(toDiscordColor("#11223344"), "#11223344");
    assert.equal(toDiscordColor("transparent"), "transparent", "読めない色はそのまま");
    assert.throws(() => discordHexWithOpacity("rgba(10, 20, 30, 0.5)", 0.5), /Invalid hex color format/, "v0.0.33 で落ちた形");
});

test("単色・写真・グラデーションのどれでも、Discord が透明度を足せる色を返す", { skip }, () => {
    const themes: Record<string, Record<string, unknown>> = {
        単色: { preset: "sakura", gradient: false },
        写真: { preset: "sakura", gradient: false, images: ["nexcord-local:a.jpg"], activeImage: "nexcord-local:a.jpg", panelOpacity: 60 },
        グラデーション: { preset: "nexcord", gradient: true, gradientPreset: "sunset" },
        自分の色: { preset: "custom", customBase: "#202030", customAccent: "#ff8800", gradient: false }
    };
    const contexts = [undefined, {}, { gradient: { id: 12 } }, { gradient: null }];
    for (const [label, theme] of Object.entries(themes)) {
        const { tokens } = boot(theme);
        const resolve = (name: string, context: unknown) => tokens.default.internal.resolveSemanticColor("darker", tokens.tokenFor(name), context);
        for (const name of Object.keys(TOKEN_MAP)) {
            for (const context of contexts) {
                const color = resolve(name, context);
                assert.equal(typeof color, "string", `${label} ${name}`);
                assert.doesNotThrow(() => discordHexWithOpacity(color, 0.5), `${label} ${name} ${JSON.stringify(context)} → ${color}`);
            }
        }
        // v0.0.33 で落ちた組み合わせ：単色のとき、グラデーションの中の「押したときの背景」
        if (label === "単色") assert.match(resolve("BACKGROUND_MODIFIER_HOVER", { gradient: { id: 12 } }), /^#[0-9a-f]{8}$/);
    }
});

test("写真のときのグラデーションの色は、テーマの地の色から作る", () => {
    assert.deepEqual(photoGradientColors({ preset: "sakura" })[1], "#2a1720");
    assert.equal(photoGradientColors({ preset: "custom", customBase: "#203040" })[1], "#203040");
    assert.equal(photoGradientColors({ preset: "custom", customBase: "だめ" })[1], photoGradientColors({ preset: "nexcord" })[1]);
    assert.equal(photoGradientColors(undefined).length, 3);
    assert.ok(photoGradientColors({ preset: "sakura" }).every(c => /^#[0-9a-f]{6}$/.test(c)));
});

test("写真のとき、グラデーションの部品の代わりに、写真を敷いた箱を描く（中身はその上にそのまま）", () => {
    const createElement = (type: unknown, props: unknown, ...children: unknown[]) => ({ type, props, children });
    setUIForTesting({ createElement } as any, { View: "View" } as any);
    try {
        const Photo = () => null;
        setPhotoStandIn(Photo);
        const out = photoStandIn({ style: { flex: 1 }, children: "中身" }) as any;
        assert.equal(out.type, "View");
        assert.deepEqual(out.props, { style: { flex: 1 }, pointerEvents: "box-none" }, "大きさ・位置は元のまま、押す操作は中身に通す");
        assert.equal(out.children[0].type, Photo, "写真が先（下）");
        assert.equal(out.children[1], "中身", "中身は写真の上");
        setPhotoStandIn(undefined);
        assert.equal((photoStandIn({ children: "中身" }) as any).children[0], null, "写真の部品がなければ透明な箱");
    } finally {
        setUIForTesting(undefined, undefined);
    }
});

test("写真の位置：画面の外（横から入ってくる途中）の位置は使わない", () => {
    assert.ok(usableOffset(0, 0, 390, 844));
    assert.ok(usableOffset(72, 120, 390, 844), "一覧のように画面の途中から始まる部品");
    assert.ok(!usableOffset(390, 0, 390, 844), "画面の右の外");
    assert.ok(!usableOffset(Number.NaN, 0, 390, 844));
});

test("写真＋グラデーション：テーマの色のグラデーションの土台だけを写真にし、地を描く部品と帯の色を透かす", { skip }, () => {
    const { ctx } = boot({ preset: "sakura", gradient: true, gradientPreset: "sunset", gradientAngle: 45, gradientOverlay: 40, images: ["nexcord-local:a.jpg"], activeImage: "nexcord-local:a.jpg" });
    const LinearGradient = vm.runInContext("__r(92).default", ctx);
    const draw = (props: Record<string, unknown>) => new LinearGradient(props).render();
    // テーマの色（サンセット）なら写真の箱（ここには React がないので中身そのもの）
    assert.equal(draw({ colors: ["#ffb15a", "#8a4dff"], children: "中" }), "中");
    assert.equal(draw({ colors: ["#ffb15a00", "#ff5e8a", "#8a4dff"], children: "幕" }), "幕", "透明な色は数えない");
    assert.equal(draw({ colors: ["transparent", gradientContextColors(["#ffb15a", "#ff5e8a", "#8a4dff"], 45)["gradient.bottom"]], children: "下" }), "下", "見出しなどの暗い色も");
    // ほかの色のグラデーション（プロフィールなど）はそのまま
    assert.equal(draw({ colors: ["#000000", "#ffffff"] }).type, "RNLinearGradient");
    // チャットの地を描く部品は、描いたものを壊さない（写真の部品が未登録の、このテストではそのまま）
    assert.equal(vm.runInContext("__r(93).default", ctx)({}).props.children, "地");
    // グラデーションの端の色は、同じ書き方のまま透明にする（Discord の色の関数は 16 進しか読めない）
    assert.equal(vm.runInContext("__r(94).useGradientBottom()", ctx), "#271c3300");
    assert.deepEqual({ ...vm.runInContext("__r(94).useGradientTop()", ctx) }, { backgroundColor: "#33272c00", other: 1 });
});

test("写真のとき：グラデーションの地の色で塗る色はほとんど透明にし、ほかの色と、グラデーションだけのときはそのまま", { skip }, () => {
    const theme = { preset: "sakura", gradient: true, gradientPreset: "sunset", gradientAngle: 45, gradientOverlay: 40, images: ["nexcord-local:a.jpg"], activeImage: "nexcord-local:a.jpg" };
    const { ctx, tokens } = boot(theme);
    const colors = gradientColorsFor({ ...GRADIENT_DEFAULTS, gradient: true, gradientPreset: "sunset", gradientAngle: 45 });
    const ground = gradientContextColors(colors, 45);
    const resolve = (t: any, name: string) => t.default.internal.resolveSemanticColor("darker", t.tokenFor(name), { gradient: { id: 12 } });
    // v0.0.42 の実機の、入力欄のまわりの帯（グラデーションの端の色）
    ctx.nextColor = ground["gradient.bottom"];
    assert.equal(resolve(tokens, "MOBILE_KEYBOARD_GAP_BACKGROUND"), ground["gradient.bottom"] + "33", "濃さを 2 割に");
    ctx.nextColor = ground["gradient.top"] + "cc";
    assert.equal(resolve(tokens, "BACKGROUND_BASE_LOW"), ground["gradient.top"] + "29", "半透明なら、その濃さの 2 割");
    ctx.nextColor = ground["gradient.primary"];
    assert.equal(resolve(tokens, "TEXT_BRAND_SOMETHING"), ground["gradient.primary"], "明るい元の色（文字やアイコンにも使う）は変えない");
    ctx.nextColor = ground["gradient.bottom"];
    assert.equal(resolve(tokens, "TEXT_ON_GRADIENT"), ground["gradient.bottom"], "文字の色は、同じ色でも消さない");
    ctx.nextColor = "#123456";
    assert.equal(resolve(tokens, "BACKGROUND_BASE_LOW"), "#123456", "ほかの色はそのまま");
    // グラデーションだけのときは、地の色をそのまま使う
    const only = boot({ preset: "sakura", gradient: true, gradientPreset: "sunset", gradientAngle: 45 });
    only.ctx.nextColor = ground["gradient.bottom"];
    assert.equal(resolve(only.tokens, "MOBILE_KEYBOARD_GAP_BACKGROUND"), ground["gradient.bottom"]);
    // メッセージの一覧は、写真の部品が未登録のこのテストでは、描いたものをそのまま返す（壊さない）
    const chat = vm.runInContext("__r(95).default", ctx);
    assert.equal(chat.type({ channelId: "1" }).props.channelId, "1");
    assert.equal(vm.runInContext("__r(95).useChatViewThing()", ctx), 1, "フックは包まない");
});

test("グラデーションだけのときは、土台も帯の色もそのまま", { skip }, () => {
    const { ctx } = boot({ preset: "sakura", gradient: true, gradientPreset: "sunset" });
    const LinearGradient = vm.runInContext("__r(92).default", ctx);
    assert.equal(new LinearGradient({ colors: ["#ffb15a", "#8a4dff"] }).render().type, "RNLinearGradient");
    assert.equal(vm.runInContext("__r(94).useGradientBottom()", ctx), "#271c33");
});

test("色を読む・同じ書き方のまま透明にする", () => {
    assert.deepEqual(readColor("#fff"), [255, 255, 255, 1]);
    assert.deepEqual(readColor("#ff000080"), [255, 0, 0, 128 / 255]);
    assert.deepEqual(readColor(0x80ff0000), [255, 0, 0, 128 / 255], "processColor のあとの数（0xAARRGGBB）");
    assert.deepEqual(readColor("transparent"), [0, 0, 0, 0]);
    assert.equal(readColor("red"), undefined);
    assert.equal(clearColor("#271c33"), "#271c3300");
    assert.equal(clearColor("#271c33ff"), "#271c3300");
    assert.equal(clearColor("rgb(1, 2, 3)"), "rgba(1, 2, 3, 0)");
    assert.equal(clearColor("red"), "red", "読めない色はそのまま");
    assert.equal(clearColor(5), 5);
    assert.equal(isThemeGradientColors(["#000000", "#ffffff"]), false, "テーマのグラデーションがないときは写真にしない");
    assert.equal(isThemeGradientColors(["#000000"]), false);
});

test("写真の箱：元の部品が描いたものの外側の形を使い、地を描く部品にはいちばん下に写真を敷く", () => {
    const createElement = (type: unknown, props: any, ...children: unknown[]) => ({ type, props: { ...(props ?? {}), children: children.length > 1 ? children : children[0] }, key: props?.key ?? null });
    const cloneElement = (el: any, props: any, ...children: unknown[]) => ({ ...el, props: { ...el.props, ...(props ?? {}), children } });
    setUIForTesting({ createElement, cloneElement } as any, { View: "View" } as any);
    try {
        const Photo = () => null;
        setPhotoStandIn(Photo);
        const box = photoFromRendered({ type: "LinearGradient", props: { style: { position: "absolute", top: 0 } } }, { style: { opacity: 1 }, children: "中身" }) as any;
        assert.deepEqual(box.props.style, { position: "absolute", top: 0 }, "元が描いた外側の形");
        assert.equal(box.props.children[0].type, Photo);
        assert.equal(box.props.children[1], "中身");
        assert.deepEqual((photoFromRendered(null, { style: { flex: 1 } }) as any).props.style, { flex: 1 }, "描いたものがなければ渡された形");

        const under = underlayPhoto({ type: "View", props: { style: { flex: 1, backgroundColor: "#222222" }, children: "地" } }) as any;
        assert.deepEqual(under.props.style, [{ flex: 1, backgroundColor: "#222222" }, { backgroundColor: "transparent" }], "地の色は透かす");
        assert.equal(under.props.children[0].type, Photo, "写真がいちばん下");
        assert.equal(under.props.children[1], "地");
        assert.equal(underlayPhoto("文字"), "文字", "部品でなければそのまま");
        const withFoot = underlayPhoto({ type: "View", props: { style: { flex: 1 }, children: "地" } }, "帯") as any;
        assert.deepEqual(withFoot.props.children.slice(1), ["帯", "地"], "画面の下の帯は写真のすぐ上・中身より下");
        setPhotoStandIn(undefined);
        const plain = { type: "View", props: { children: "地" } };
        assert.equal(underlayPhoto(plain), plain, "写真の部品がなければそのまま");
    } finally {
        setUIForTesting(undefined, undefined);
    }
});

test("メッセージの一覧：一覧の 1 つ前に写真を置き、ネイティブの箱の濃い地だけを透かす", () => {
    const createElement = (type: unknown, props: any, ...children: unknown[]) => ({ type, props: { ...(props ?? {}), children: children.length > 1 ? children : children[0] }, key: props?.key ?? null });
    const cloneElement = (el: any, props: any) => ({ ...el, props: { ...el.props, ...(props ?? {}) } });
    setUIForTesting({ createElement, cloneElement, Fragment: "Fragment" } as any, { View: "View" } as any);
    try {
        const Photo = () => null;
        setPhotoStandIn(Photo);
        const chat = { type: "DCDChat", props: { style: { flex: 1, backgroundColor: "#080808" } } };
        const out = photoBehind(chat) as any;
        assert.equal(out.type, "Fragment");
        assert.equal(out.props.children[0].type, Photo, "写真が先（奥）");
        assert.deepEqual(out.props.children[1].props.style, [{ flex: 1, backgroundColor: "#080808" }, { backgroundColor: "transparent" }], "一覧の黒い地は透かす");
        const clear = { type: "DCDChat", props: { style: [{ flex: 1 }, { backgroundColor: "#08080800" }] } };
        assert.equal((photoBehind(clear) as any).props.children[1], clear, "透明な地はそのまま");
        function Inner() { return null; }
        const part = { type: Inner, props: { style: { backgroundColor: "#080808" } } };
        assert.equal((photoBehind(part) as any).props.children[1], part, "部品の地は変えない（中で描く箱は分からない）");
        assert.equal(photoBehind(null), null);
        setPhotoStandIn(undefined);
        assert.equal(photoBehind(chat), chat, "写真の部品がなければそのまま");
    } finally {
        setUIForTesting(undefined, undefined);
    }
});

test("写真の上の、テーマの地の色の膜：パネルの濃さで透明から 45% まで", () => {
    assert.equal(panelVeil(100, "#2a1720"), "rgba(42, 23, 32, 0.45)");
    assert.equal(panelVeil(50, "#2a1720"), "rgba(42, 23, 32, 0.225)");
    assert.equal(panelVeil(0, "#2a1720"), "rgba(42, 23, 32, 0)");
    assert.equal(panelVeil(150, undefined), "rgba(0, 0, 0, 0.45)", "地の色が分からなければ黒、濃さは 100% まで");
    assert.equal(panelVeil(Number.NaN, "#2a1720"), "rgba(42, 23, 32, 0)");
});

test("写真の置き方：箱にすき間ができないよう、ずらす量を収める", () => {
    const win = { width: 390, height: 844 };
    // 滑って入ってくる途中で測った古い位置（x=160）のまま、箱は x=76 から右端まで（幅 314）
    assert.deepEqual(photoPlacement([160, 0], [314, 844], win), { left: -76, top: 0, width: 390, height: 844 });
    // チャットのように画面いっぱいの箱なら、古い位置でもずらさない
    assert.deepEqual(photoPlacement([300, 0], [390, 700], win), { left: 0, top: 0, width: 390, height: 844 });
    // 下にある箱（入力欄のあたり）は、画面の下の部分の写真を見せる
    assert.deepEqual(photoPlacement([0, 760], [390, 84], win), { left: 0, top: -760, width: 390, height: 844 });
    // 正しく測れていれば、そのまま画面の左上にそろえる
    assert.deepEqual(photoPlacement([76, 100], [314, 600], win), { left: -76, top: -100, width: 390, height: 844 });
    // 箱の大きさが分からないうちは、測った位置のまま
    assert.deepEqual(photoPlacement([40, 20], [0, 0], win), { left: -40, top: -20, width: 390, height: 844 });
});

test("ネイティブの部品の地：backgroundColor と style の地の色を透明にする（チャットの一覧が暗い板・入力欄が紫の帯になった件）", () => {
    const seen: string[] = [];
    const props = { backgroundColor: "#120f11e8", style: [{ flex: 1 }, { backgroundColor: "#271c33" }], rows: 3 };
    const out = clearGroundProps(props, before => seen.push(before)) as any;
    assert.equal(out.backgroundColor, "#00000000");
    assert.deepEqual(out.style, [[{ flex: 1 }, { backgroundColor: "#271c33" }], { backgroundColor: "transparent" }]);
    assert.equal(out.rows, 3, "ほかの項目はそのまま");
    assert.deepEqual(seen, ["#120f11e8", "style #271c33"]);
    assert.equal(props.backgroundColor, "#120f11e8", "元の props は変えない");
    const clear = { backgroundColor: "#00000000", style: { backgroundColor: "transparent" } };
    assert.equal(clearGroundProps(clear), clear, "透明ならそのまま");
    const none = { style: { flex: 1 } };
    assert.equal(clearGroundProps(none), none);
});

test("ネイティブの部品の差し替え：ref をそのまま渡し、写真でないときは props を変えない", () => {
    const created: any[] = [];
    const createElement = (type: unknown, props: any) => { created.push({ type, props }); return { type, props }; };
    const forwardRef = (render: any) => ({ $$typeof: Symbol.for("react.forward_ref"), render });
    setUIForTesting({ createElement, forwardRef } as any, {} as any);
    try {
        const exports: any = { default: "DCDChat" };
        assert.equal(wrapNativeGround(exports, "チャットの一覧"), true);
        assert.notEqual(exports.default, "DCDChat");
        const ref = { current: null };
        exports.default.render({ backgroundColor: "#120f11e8" }, ref);
        assert.equal(created[0].type, "DCDChat");
        assert.equal(created[0].props.ref, ref, "ref はそのまま");
        assert.equal(created[0].props.backgroundColor, "#120f11e8", "写真でないときは変えない");
        const frozen = Object.freeze({ default: "DCDChatInput" });
        assert.equal(wrapNativeGround(frozen as any, "入力欄"), false, "書き換えられなければ false");
        assert.equal(wrapNativeGround({ default: undefined } as any, "x"), false);
    } finally {
        setUIForTesting(undefined, undefined);
    }
});

test("地の色の板：グラデーションの地の色そのものの style だけを、ほとんど透明にする（入力欄の紫の帯・手を振るの地）", () => {
    const grounds = new Set(["#271c33", "#33272c"]);
    assert.deepEqual(clearGroundPlate({ backgroundColor: "#271C33" }, grounds), [{ backgroundColor: "#271C33" }, { backgroundColor: "#271c331f" }]);
    const nested = [{ flex: 1 }, [{ backgroundColor: "#000000" }, { backgroundColor: "#33272cff" }]];
    assert.deepEqual(clearGroundPlate(nested, grounds), [nested, { backgroundColor: "#33272c1f" }], "いちばん後ろの色を見る");
    assert.equal(clearGroundPlate([{ backgroundColor: "#271c33" }, { backgroundColor: "#111111" }], grounds), undefined, "効くのは後ろの色");
    assert.equal(clearGroundPlate({ backgroundColor: "#271c3380" }, grounds), undefined, "半透明の色は Discord の意図なので残す");
    assert.equal(clearGroundPlate({ flex: 1 }, grounds), undefined);
    assert.equal(clearGroundPlate(null, grounds), undefined);
});

test("写真のとき：影の部品は影だけ消して中身（入力中の表示）を残し、スタンプのあいさつは中の地を透かす", async () => {
    const { photoOnly, clearInside } = await import("../src/js/theme/gradient");
    const createElement = (type: unknown, props: any, ...children: unknown[]) => ({ type, props: { ...(props ?? {}), children: children.length > 1 ? children : children[0] }, key: props?.key ?? null });
    const cloneElement = (el: any, props: any, ...children: unknown[]) => ({ ...el, props: { ...el.props, ...(props ?? {}), ...(children.length ? { children: children.length > 1 ? children : children[0] } : {}) } });
    setUIForTesting({ createElement, cloneElement } as any, { View: "View" } as any);
    try {
        setPhotoStandIn(() => null);
        const typing = { type: "TypingIndicator", props: {} };
        const kept = photoOnly({ type: "LinearGradient", props: { style: { position: "absolute", bottom: 0, backgroundColor: "#271c33" }, children: typing } }) as any;
        assert.equal(kept.type, "View");
        assert.equal(kept.props.style.backgroundColor, undefined, "影の地の色はなくす");
        assert.equal(kept.props.style.position, "absolute", "置き場所は元のまま");
        assert.equal(kept.props.children, typing, "入力中の表示は残す");
        assert.equal(photoOnly({ type: "LinearGradient", props: { style: {} } }), null, "中身がなければ何も描かない");
        // v0.0.51 の実機：影の子の紫のグラデーションまで残り、DM の下半分が塗りつぶされた
        const shade = { type: "LinearGradient", props: { colors: ["#271c3300", "#271c33"] } };
        const plate = { type: "View", props: { style: { backgroundColor: "#271c33" } } };
        const mixed = photoOnly({ type: "View", props: { style: { position: "absolute" }, children: [shade, typing, plate] } }) as any;
        assert.ok(Array.isArray(mixed.props.children), "残した子は 2 つ");
        assert.equal(mixed.props.children.length, 2);
        assert.equal(mixed.props.children[0], typing, "入力中の表示は残す");
        assert.deepEqual(mixed.props.children[1].props.style, [{ backgroundColor: "#271c33" }, { backgroundColor: "transparent" }], "子の地の色も透かす");
        assert.equal(photoOnly({ type: "View", props: { style: {}, children: shade } }), null, "影だけなら何も描かない");
        assert.equal(photoOnly({ type: "Fragment", props: { children: typing } }, false), null, "タブバーの後ろの影は子ごと描かない");

        const sticker = { type: "Image", props: {} };
        const greeting = { type: "View", props: { style: { padding: 8 }, children: { type: "View", props: { style: { backgroundColor: "#271c33" }, children: sticker } } } };
        const cleared = clearInside(greeting) as any;
        assert.deepEqual(cleared.props.children.props.style, [{ backgroundColor: "#271c33" }, { backgroundColor: "transparent" }], "中の板を透かす");
        assert.equal(cleared.props.children.props.children, sticker, "スタンプはそのまま");
        const plain = { type: "View", props: { style: { padding: 8 }, children: "文字" } };
        assert.equal(clearInside(plain), plain, "地の色がなければそのまま");
    } finally {
        setPhotoStandIn(undefined);
        setUIForTesting(undefined, undefined);
    }
});

test("写真のとき、黒い影は薄くする（ほかの色の並びは変えない）", async () => {
    const { softenBlackScrim, SCRIM_SOFTEN } = await import("../src/js/theme/gradient");
    const softer = softenBlackScrim(["#000000b3", "rgba(0,0,0,0)"]);
    assert.ok(softer, "黒 70% から透明への影は薄くする");
    const alpha = Number(/([\d.]+)\)$/.exec(softer![0])![1]);
    assert.ok(Math.abs(alpha - 0.7 * SCRIM_SOFTEN) < 0.02, `薄くした濃さ ${alpha}`);
    assert.equal(softer![1], "rgba(0, 0, 0, 0)");
    assert.equal(softenBlackScrim(["#271c33", "#271c3300"]), undefined, "テーマの色は変えない");
    assert.equal(softenBlackScrim(["#00000022", "rgba(0,0,0,0)"]), undefined, "もともと薄い影は変えない");
    assert.equal(softenBlackScrim(["#000000b3", "#000000b3", "rgba(0,0,0,0)"]), undefined, "3 色の並びは変えない");
});

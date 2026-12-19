/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// 実機の Discord の中身を調べて報告する。開発中に、Discord のどこへ手を入れられるかを確かめるため。
// 何も書き換えず、見るだけ。

import { byProps, countInitialized, find, getRegistry, hookState, initDepthStats, isMap, nameOf, requireModule } from "./metro";
import { defineStats, pathStats, tracked } from "./metro/hook";
import { entryState } from "./ui/settingsEntry";
import { themeReport, themeState } from "./theme";
import { messageEventsState } from "./api/messageEvents";
import { crowdedPatches, patchDepthState } from "./api/patcher";
import { condenseStack, crumbLines, nexcordLogLines, overflowLine, pressStackLines, reentryLine, savedTraceLines, sendStackLines, sendTargetsReport, sendTraceLines, sendTraceState } from "./api/sendTrace";
import { isRunning } from "./api/plugins";
import { plugins } from "./plugins";
import { chatInputState } from "./plugins/mireiAI/chatInput";
import { chatLayoutReport } from "./ui/chatLayout";
import { pcSyncReport } from "./plugins/pcSync";
import { notifyState } from "./plugins/nexcordNotifyRules";
import { liteState } from "./plugins/nexcordLite";
import { navigatorReport } from "./plugins/nexcordNavigator";
import { tabBarReport } from "./plugins/nexcordTabBar";
import { noPromosState } from "./plugins/nexcordNoPromos";

function chatInputReport() {
    const { wrapped, mounted, placement, rootType, path } = chatInputState;
    const where = placement === "inside" ? `入力欄の中（${path || "-"}・下の余白 ${chatInputState.bottomPad < 0 ? "分からない" : chatInputState.bottomPad}・画面の下との隙間 ${chatInputState.measuredGap < 0 ? "測っていない" : chatInputState.measuredGap}）` : placement === "outside" ? `入力欄の上に浮かべる（いちばん外が ${rootType || "不明"}・たどれたところ ${path || "-"}）` : "まだ描かれていない";
    return wrapped.length
        ? `入力欄に合わせて出す（包んだ部品 ${wrapped.join(", ")} / いま出ている入力欄 ${mounted} / バーの場所 ${where}）`
        : "入力欄の部品が見つからないので、チャンネルを開いている間に出す";
}
import { copyToClipboard, getNativeModule, showNativeAlert } from "./native/modules";
import { nativeState, tweakHas, tweakSupports, tweakTrace } from "./native/commands";
import { actionSheetState } from "./api/actionSheet";
import { messageRowsState } from "./api/messageRows";

declare const NEXCORD_VERSION: string;

const NATIVE_MODULES = [
    "AlertManager", "PlatformConstants", "NativeFileModule", "DCDFileManager", "FileManager",
    "RNCClipboard", "NativeClipboardModule", "Clipboard", "MMKVNative", "NativeMMKV", "DCDTheme", "NativeThemeModule"
];

function describe(value: unknown) {
    if (value === null) return "null";
    if (isMap(value)) return `Map(${value.size})`;
    if (Array.isArray(value)) return `Array(${value.length})`;
    return typeof value;
}

function safe<T>(fn: () => T, fallback: T): T {
    try {
        return fn();
    } catch {
        return fallback;
    }
}

/** Object.keys。読めなければ空 */
function keysOf(value: unknown): string[] {
    try {
        return value && (typeof value === "object" || typeof value === "function") ? Object.keys(value) : [];
    } catch {
        return [];
    }
}

/**
 * モジュールの export の名前と default の名前（設定画面の部品を見るとき用）。
 * ループの中で safe(() => …) を作らないよう、1 つずつここで調べる（api/patcher.ts を参照）
 */
function describeExports(mod: { id: unknown; isInitialized?: boolean; publicModule?: { exports?: unknown; }; }): string {
    const exports = safe(() => mod.isInitialized ? mod.publicModule?.exports : requireModule(mod.id), undefined) as any;
    const keys = keysOf(exports).slice(0, 30);
    const def = safe(() => nameOf(exports?.default) ?? typeof exports?.default, "");
    return `[${keys.join(",")}] default=${def}`;
}

export function collectDiagnostics(native: { tweakVersion?: string; loadPath?: string; bundleSource?: string; } | undefined) {
    const g = globalThis as any;
    const lines: string[] = [];
    const add = (label: string, value: unknown) => lines.push(`${label}: ${String(value)}`);

    add("Nexcord", `${NEXCORD_VERSION} / tweak ${native?.tweakVersion ?? "なし"} / ${native?.loadPath ?? "-"} / ${native?.bundleSource ?? "-"}`);
    add("tweak の機能", (["reload", "menu", "pickImage", "shareFile", "deleteBackground"] as const).map(c => `${c}${tweakSupports(c) ? "○" : "×"}`).join(" "));
    add("tweak への頼み", `送った ${nativeState.sent}・直接 ${nativeState.viaBridge}・予備の道 ${nativeState.viaStore}・時間切れ ${nativeState.timeouts}・やめた ${nativeState.cancelled}・予備の道 ${tweakHas("results") ? nativeState.store : "なし（tweak 0.0.18 から）"}・最後 ${nativeState.last || "-"}`);
    const trace = safe(() => tweakTrace(8), [] as string[]);
    if (trace.length) add("tweak の進み具合", trace.join(" / "));
    add("Bridgeless", String(g.RN$Bridgeless));
    add("Hermes", safe(() => g.HermesInternal?.getRuntimeProperties?.()["OSS Release Version"] ?? "?", "?"));

    const constants = safe(() => (getNativeModule("PlatformConstants")?.module.getConstants as () => any)?.(), undefined);
    const rn = constants?.reactNativeVersion;
    add("RN", rn ? `${rn.major}.${rn.minor}.${rn.patch}${rn.prerelease ? "-" + rn.prerelease : ""}` : "?");
    add("iOS", constants?.osVersion ?? "?");

    add("__d の横取り", `${hookState()}（呼ばれた数 ${defineStats.calls}、引数の数 ${JSON.stringify(defineStats.argCounts)}）`);
    add("4 つめ以降の引数", `${JSON.stringify(defineStats.extraArgTypes)} ${defineStats.extraArgSamples.join(" | ")}`);
    const withPath = safe(() => [...tracked.values()].filter(m => m.filePath).length, 0);
    add("パス付きモジュール", `${withPath}（fileFinishedImporting: ${pathStats.tracker}）`);
    add("設定の入口", `定義 ${entryState.config} / 一覧 ${entryState.overview} / 開発者設定 ${entryState.dev}`);
    add("テーマ", `変換 ${themeState.resolver} / 置き換え ${themeState.replaced} 回`);
    add("送信前の処理", messageEventsState.status);
    add("送信の記録", `${sendTraceState.status}（送信を押した ${sendTraceState.presses} 回・sendMessage ${sendTraceState.sends} 回・エラー ${sendTraceState.errors} 回）`);
    for (const line of safe(() => sendTraceLines(), [] as string[])) lines.push(line);
    add("送信の部品", safe(() => sendTargetsReport(), "調べられない"));
    const saved = safe(() => savedTraceLines(), [] as string[]);
    if (saved.length) {
        add("残した記録（アプリが落ちても残る）", "");
        for (const line of saved) lines.push(line);
    }
    const stackLines = safe(() => sendStackLines(), [] as string[]);
    if (stackLines.length) {
        add("エラーの呼び出し順", `${stackLines.filter(l => !l.startsWith("    ")).length} 件`);
        for (const line of stackLines) lines.push(line);
    }
    const overflow = safe(() => overflowLine(), "");
    if (overflow) add("呼び出しが深すぎるエラー", overflow);
    const reentry = safe(() => reentryLine(), "");
    if (reentry) add("輪を断った関数", reentry);
    const crumbs = safe(() => crumbLines(), [] as string[]);
    if (crumbs.length) {
        add("エラーや固まりの瞬間に動いていた処理", "");
        for (const line of crumbs) lines.push(line);
    }
    const press = safe(() => pressStackLines(), [] as string[]);
    if (press.length) {
        add("送信を押したときの呼び出し順", "");
        for (const line of press) lines.push(line);
    }
    const nexLogs = safe(() => nexcordLogLines(), [] as string[]);
    if (nexLogs.length) {
        add("Nexcord のログ（エラーと注意）", "");
        for (const line of nexLogs) lines.push(line);
    }
    add("包んだ関数の入れ子", `いちばん深く ${patchDepthState.max} 段・包んだ数 ${patchDepthState.patched}${patchDepthState.deep ? `・深くなったときの並び ${patchDepthState.deep}` : ""}`);
    for (const line of safe(() => condenseStack(patchDepthState.stack), [] as string[])) lines.push(`    ${line.slice(0, 200)}`);
    const caught = Object.entries(patchDepthState.caught);
    if (caught.length) add("包みで受け止めたエラー", caught.map(([m, n]) => `${m} ${n} 回`).join("、"));
    const crowded = safe(() => crowdedPatches(), [] as string[]);
    if (crowded.length) add("重なりの多いパッチ", crowded.join(" / "));
    add("モジュールの初期化の入れ子", `いちばん深く ${initDepthStats.max} 段${initDepthStats.chain ? `（内側 ${initDepthStats.chain}）` : ""}`);
    for (const line of safe(() => condenseStack(initDepthStats.stack), [] as string[])) lines.push(`    ${line.slice(0, 200)}`);
    add("動いているプラグイン", plugins.filter(p => isRunning(p.name)).map(p => p.name).join(", ") || "なし");
    add("長押しメニュー", `${actionSheetState.status}（${actionSheetState.method || "-"}）`);
    add("メッセージの行", `${messageRowsState.status}（${messageRowsState.via || "-"}、行 ${messageRowsState.rows}・変更 ${messageRowsState.changed}・拒否 ${messageRowsState.rejected}）`);
    if (isRunning("MireiAI")) add("Mirei のボタン", chatInputReport());
    add("チャットの配置", chatLayoutReport());
    if (isRunning("NexcordNotifyRules")) add("通知ルール", `${notifyState.status}（知らせた数 ${notifyState.shown}）`);
    if (isRunning("NexcordNoPromos")) add("宣伝消し", `${noPromosState.status}（一覧 ${noPromosState.names}・手を入れた ${noPromosState.patched.join(", ") || "なし"}・隠した ${noPromosState.hidden.join(", ") || "なし"}）`);
    if (isRunning("NexcordLite")) add("軽量モード", `${liteState.status}（電池 ${liteState.power}・書き換えの上限 ${liteState.frameCap}・返した回数 ${liteState.trims}・${liteState.last}・戻した設定 ${liteState.restored}）`);
    if (isRunning("NexcordTabBar")) add("タブバー", tabBarReport());
    if (isRunning("NexcordPcSync")) add("PC と同期", pcSyncReport());
    if (isRunning("NexcordNavigator")) {
        const nav = navigatorReport();
        add("整理パネル", `開いた ${nav.opened} 回・移った ${nav.jumps} 回・移れなかった ${nav.failed} 回・移り方 ${nav.navigate}・ないストア ${nav.stores}・ホーム画面のメニュー ${nav.shortcuts}・最近 ${nav.recents} 件`);
    }

    const reg = getRegistry();
    if (reg) {
        add("モジュール一覧", `${reg.kind}（${reg.size} 個、初期化済み ${countInitialized()} 個）`);
        const first = safe(() => {
            for (const [, rec] of reg.entries()) if (rec) return Object.keys(rec).join(",");
            return "";
        }, "");
        add("記録の形", first);

        const checks: [string, () => unknown][] = [
            ["React", () => find(byProps("createElement", "useState"))],
            ["ReactNative", () => find(byProps("View", "Text", "StyleSheet"))],
            ["FluxDispatcher", () => find(byProps("dispatch", "subscribe", "_actionHandlers"))],
            ["UserStore", () => find(m => typeof m.getCurrentUser === "function" && typeof m.getUser === "function")],
            ["MessageActions", () => find(byProps("sendMessage", "editMessage"))],
            ["i18n", () => find(byProps("Messages")) ?? find(byProps("intl", "t"))]
        ];
        lines.push("見つかったもの: " + checks.map(([label, fn]) => `${label}${safe(fn, undefined) ? "○" : "×"}`).join(" "));

        // 設定画面に手を入れるための手がかり
        const settingKeys = new Set<string>();
        const settingNames = new Set<string>();
        safe(() => {
            for (const [, rec] of reg.entries()) {
                if (!rec?.isInitialized) continue;
                const exports = rec.publicModule?.exports as any;
                if (!exports || typeof exports !== "object") continue;
                for (const key of Object.keys(exports)) {
                    if (/setting/i.test(key) && settingKeys.size < 25) settingKeys.add(key);
                }
                const name = nameOf(exports.default);
                if (name && /setting/i.test(name) && settingNames.size < 25) settingNames.add(name);
            }
        }, undefined);
        add("Setting を含む export", [...settingKeys].join(", ") || "なし");
        add("Setting を含むコンポーネント", [...settingNames].join(", ") || "なし");
    } else {
        add("モジュール一覧", "見つからない");
    }

    if (!reg) {
        add("globalThis.modules", describe(g.modules));
        add("ネイティブモジュール", NATIVE_MODULES.map(n => `${n}${getNativeModule(n) ? "○" : "×"}`).join(" "));
    }

    return lines.join("\n");
}

/** 設定画面まわりのモジュールを詳しく調べる（コピー用の長い報告） */
export function collectSettingsDetails() {
    const lines: string[] = [];
    const paths = [...tracked.values()].filter(m => m.filePath && /user_settings|settings\/|Settings/.test(m.filePath));
    lines.push(safe(themeReport, "テーマの様子を集められませんでした"));
    lines.push(`設定まわりのパス: ${paths.length} 個`);

    lines.push(`設定の入口: 定義 ${entryState.config} / 一覧 ${entryState.overview} / 開発者設定 ${entryState.dev}`);
    lines.push(`Mirei のボタン: ${chatInputReport()}`);
    if (chatInputState.seen.length) lines.push("  入力欄まわりのファイル:\n" + chatInputState.seen.map(l => "    " + l).join("\n"));
    if (entryState.sample) lines.push(`  見本の項目: ${entryState.sample}`);
    if (entryState.parents) lines.push(`  既存の項目の parent: ${entryState.parents}`);
    if (entryState.node) lines.push(`  一覧の node: ${entryState.node}`);
    if (entryState.outline) lines.push("  一覧の画面のあらまし:\n" + entryState.outline.split("\n").map(l => "    " + l).join("\n"));
    if (entryState.modules.length) lines.push("  設定画面の部品:\n" + entryState.modules.map(l => "    " + l).join("\n"));
    else lines.push("  設定画面の部品: まだ読み込まれていない（Discord の設定を一度開いてから診断を出してください）");
    const config = safe(() => find(byProps("SETTING_RENDERER_CONFIG"))?.SETTING_RENDERER_CONFIG, undefined) as Record<string, any> | undefined;
    if (config) {
        const keys = Object.keys(config);
        lines.push(`  SETTING_RENDERER_CONFIG: ${keys.length} 個 [${keys.slice(0, 40).join(",")}]`);
        const types: Record<string, number> = {};
        for (const k of keys) {
            const type = String(config[k]?.type);
            types[type] = (types[type] ?? 0) + 1;
        }
        lines.push(`  種類: ${JSON.stringify(types)}`);
    }

    const targets = /user_settings\/(core|overview)\/native\/|SettingsNavigator|SettingsOverviewScreen|SettingRenderer|settingConstants|SettingsSearch/;
    let others = 0;
    for (const mod of paths) {
        const path = mod.filePath!;
        if (!targets.test(path)) {
            if (others++ < 40) lines.push(`  ${String(mod.id)} ${path}`);
            continue;
        }
        // 中身も見たいものは初期化して export を並べる
        lines.push(`* ${String(mod.id)} ${path} → ${describeExports(mod)}`);
    }
    if (!paths.length) {
        // パスがない場合は、初期化済みの export に Setting を含むものを並べる
        for (const mod of tracked.values()) {
            if (!mod.isInitialized) continue;
            const exports = mod.publicModule?.exports as any;
            if (!exports || typeof exports !== "object") continue;
            const keys = keysOf(exports);
            if (keys.some(k => /setting/i.test(k))) lines.push(`  ${String(mod.id)} [${keys.slice(0, 20).join(",")}]`);
            if (lines.length > 200) break;
        }
    }
    return lines.join("\n");
}

/** 診断を集めてアラートで見せる。「コピー」でクリップボードに入れる */
export function showDiagnostics(native: Parameters<typeof collectDiagnostics>[0]) {
    const report = collectDiagnostics(native);
    const shown = showNativeAlert("Nexcord 診断", report, ["閉じる", "コピー", "詳細をコピー"], index => {
        if (index !== 1 && index !== 2) return;
        const text = index === 2 ? report + "\n\n" + safe(collectSettingsDetails, "詳細を集められませんでした") : report;
        const via = copyToClipboard(text);
        showNativeAlert("Nexcord 診断", via ? `コピーしました（${text.length} 文字）。` : "コピーできませんでした。スクリーンショットを撮ってください。", ["OK"]);
    });
    return { report, shown };
}

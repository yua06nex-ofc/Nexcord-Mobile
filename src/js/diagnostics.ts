/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Nexus Inc. NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// 実機の Discord の中身を調べて報告する。開発中に、Discord のどこへ手を入れられるかを確かめるため。
// 何も書き換えず、見るだけ。

import { byProps, countInitialized, find, getRegistry, isMap, nameOf } from "./metro";
import { copyToClipboard, getNativeModule, showNativeAlert } from "./native/modules";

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

export function collectDiagnostics(native: { tweakVersion?: string; loadPath?: string; bundleSource?: string; } | undefined) {
    const g = globalThis as any;
    const lines: string[] = [];
    const add = (label: string, value: unknown) => lines.push(`${label}: ${String(value)}`);

    add("Nexcord", `${NEXCORD_VERSION} / tweak ${native?.tweakVersion ?? "なし"} / ${native?.loadPath ?? "-"} / ${native?.bundleSource ?? "-"}`);
    add("Bridgeless", String(g.RN$Bridgeless));
    add("Hermes", safe(() => g.HermesInternal?.getRuntimeProperties?.()["OSS Release Version"] ?? "?", "?"));

    const constants = safe(() => (getNativeModule("PlatformConstants")?.module.getConstants as () => any)?.(), undefined);
    const rn = constants?.reactNativeVersion;
    add("RN", rn ? `${rn.major}.${rn.minor}.${rn.patch}${rn.prerelease ? "-" + rn.prerelease : ""}` : "?");
    add("iOS", constants?.osVersion ?? "?");

    add("__r", `${typeof g.__r} [${safe(() => Object.keys(g.__r ?? {}).join(","), "")}]`);
    add("__d / __c", `${typeof g.__d} / ${typeof g.__c}`);
    add("globalThis.modules", describe(g.modules));
    add("fileFinishedImporting", typeof g.fileFinishedImporting);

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

    const interesting = safe(() => Object.getOwnPropertyNames(globalThis)
        .filter(k => /^__|^RN\$|module|metro|discord|dcd|import|bunny|kettu|vendetta/i.test(k))
        .slice(0, 40)
        .join(", "), "");
    add("気になるグローバル", interesting);

    add("ネイティブモジュール", NATIVE_MODULES.map(n => `${n}${getNativeModule(n) ? "○" : "×"}`).join(" "));

    return lines.join("\n");
}

/** 診断を集めてアラートで見せる。「コピー」でクリップボードに入れる */
export function showDiagnostics(native: Parameters<typeof collectDiagnostics>[0]) {
    const report = collectDiagnostics(native);
    const shown = showNativeAlert("Nexcord 診断", report, ["閉じる", "コピー"], index => {
        if (index !== 1) return;
        const via = copyToClipboard(report);
        showNativeAlert("Nexcord 診断", via ? "コピーしました。" : "コピーできませんでした。スクリーンショットを撮ってください。", ["OK"]);
    });
    return { report, shown };
}

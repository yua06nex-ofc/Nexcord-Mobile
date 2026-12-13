/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Nexus Inc. NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// NexcordTweak が Discord の JS（main.jsbundle）の直前にこのファイルを実行し、直後に後置きで
// __NEXCORD_AFTER_MAIN__ を呼ぶ。
//   直前：Metro の __d を横取りして、モジュールの一覧を作り始める（metro/hook.ts）
//   直後：Discord の準備ができてから動かすもの（診断など）
// 古い tweak（0.0.2）は Discord の直後にこのファイルを実行するので、そのときはすぐに後処理まで進める。
// ここで例外が漏れると Discord ごと落ちるので、すべて try で包む。

import * as patcher from "./api/patcher";
import { startPlugin } from "./api/plugins";
import { showDiagnostics } from "./diagnostics";
import { t } from "./i18n";
import { log, recentLogs } from "./logger";
import * as metro from "./metro";
import { plugins } from "./plugins";

declare const NEXCORD_VERSION: string;

/** NexcordTweak が前置きで渡す情報（tweak/Sources/Loader.m の NXPreamble） */
interface NativeInfo {
    tweakVersion: string;
    safeMode: boolean;
    safeReason: "" | "manual" | "crashes";
    bundleSource: string;
    directory: string;
    loadPath?: "bridgeless" | "bridge";
    showDiagnostics?: boolean;
}

const DIAGNOSTICS_DELAY_MS = 4000;

function afterMain(native: NativeInfo | undefined) {
    log("info", `Discord の準備ができました（モジュール ${metro.getRegistry()?.size ?? 0} 個）`);
    if (!native?.showDiagnostics) return;

    // 起動直後は画面がまだないので、少し待ってから出す
    const timer = (globalThis as { setTimeout?: (fn: () => void, ms: number) => unknown; }).setTimeout;
    const run = () => {
        try {
            const { report, shown } = showDiagnostics(native);
            log("info", "診断\n" + report);
            if (!shown) log("warn", "AlertManager が見つからず、診断を表示できませんでした");
        } catch (err) {
            log("error", "診断に失敗しました", err);
        }
    };
    if (timer) timer(run, DIAGNOSTICS_DELAY_MS);
    else run();
}

function main() {
    // 何よりも先に。Discord の JS が __d を入れる前でないと意味がない
    const early = metro.installMetroHook();

    const native = (globalThis as { __NEXCORD_NATIVE__?: NativeInfo; }).__NEXCORD_NATIVE__;

    const nexcord = {
        version: NEXCORD_VERSION,
        native,
        plugins,
        metro,
        patcher,
        t,
        recentLogs,
        showDiagnostics: () => showDiagnostics(native)
    };
    (globalThis as { nexcord?: typeof nexcord; }).nexcord = nexcord;

    const failed = plugins.filter(p => p.enabledByDefault && !startPlugin(p));
    log("info", t("boot.loaded", { version: NEXCORD_VERSION }), native ? `tweak ${native.tweakVersion} / ${native.loadPath ?? "-"} / ${native.bundleSource}` : "tweak なし");
    if (failed.length) log("warn", t("boot.pluginFailed", { count: failed.length }));

    let afterDone = false;
    const runAfterMain = () => {
        if (afterDone) return;
        afterDone = true;
        try {
            afterMain(native);
        } catch (err) {
            log("error", "後処理に失敗しました", err);
        }
    };
    if (early) (globalThis as { __NEXCORD_AFTER_MAIN__?: () => void; }).__NEXCORD_AFTER_MAIN__ = runAfterMain;
    else runAfterMain();
}

try {
    main();
} catch (err) {
    log("error", "Nexcord の起動に失敗しました", err);
}

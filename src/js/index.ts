/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Nexus Inc. NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// NexcordTweak が Discord の JS の直後（新方式）または直前（旧方式）にこのファイルを実行する。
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

function main() {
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

    if (native?.showDiagnostics) {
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
}

try {
    main();
} catch (err) {
    log("error", "Nexcord の起動に失敗しました", err);
}

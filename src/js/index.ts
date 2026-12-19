/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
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
import { getSettings } from "./api/settings";
import { collectDiagnostics, collectSettingsDetails, showDiagnostics } from "./diagnostics";
import { t } from "./i18n";
import { log, recentLogs } from "./logger";
import * as metro from "./metro";
import { adoptSavedAppIcon } from "./native/appIcon";
import { registerBridge } from "./native/bridge";
import { handleNativeResult } from "./native/commands";
import { emitNativeEvent } from "./native/events";
import { plugins } from "./plugins";
import { closeSettings, openSettings, patchAppRegistry } from "./ui/overlay";
import { installSettingsEntry } from "./ui/settingsEntry";
import { installTheme } from "./theme";
import { installMessageEvents } from "./api/messageEvents";
import { installSendTrace } from "./api/sendTrace";
import { panelActions } from "./ui/SettingsPanel";
import { installChatLayout } from "./ui/chatLayout";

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
    /** requested：復旧メニューから頼まれた / updated：nexcord.js が入れ替わった（tweak 0.0.4 以降） */
    diagnosticsReason?: "" | "requested" | "updated";
}

const DIAGNOSTICS_DELAY_MS = 4000;

function afterMain(native: NativeInfo | undefined) {
    log("info", `Discord の準備ができました（モジュール ${metro.getRegistry()?.size ?? 0} 個）`);
    // 古い tweak で選んだアプリのアイコンを、新しい tweak に覚えさせる（tweak の返事が届くようになってから）
    const later = (globalThis as { setTimeout?: (fn: () => void, ms: number) => unknown; }).setTimeout;
    later?.(() => {
        try { adoptSavedAppIcon(); } catch (err) { log("warn", "アプリのアイコンを引き継げませんでした", err); }
    }, 3000);
    if (!native?.showDiagnostics) return;
    // 更新のたびに出すかは設定で切り替えられる。復旧メニューから頼まれたときは必ず出す
    if (native.diagnosticsReason === "updated" && !getSettings().showDiagnosticsOnUpdate) return;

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
        showDiagnostics: () => showDiagnostics(native),
        openSettings,
        settings: getSettings
    };
    (globalThis as { nexcord?: typeof nexcord; }).nexcord = nexcord;

    const report = () => collectDiagnostics(native) + "\n\n" + collectSettingsDetails();
    panelActions.showDiagnostics = () => showDiagnostics(native);
    panelActions.collectReport = report;

    // Discord のルート画面の横に Nexcord の画面を置く（AppRegistry が初期化されたらすぐ差し替える）
    metro.waitFor(metro.byProps("registerComponent", "runApplication"), AppRegistry => {
        try {
            patchAppRegistry(AppRegistry, patcher.before);
            log("info", "AppRegistry に Nexcord の画面を組み込みました");
        } catch (err) {
            log("error", "AppRegistry に組み込めませんでした", err);
        }
    });

    // Nexcord テーマ（Discord の色の変換を包む）。色の部品が初期化される前に仕掛ける
    try {
        installTheme();
    } catch (err) {
        log("error", "テーマを組み込めませんでした", err);
    }

    // チャットの画面の細かい配置（入力中の表示を入力欄から離す）
    try {
        installChatLayout();
    } catch (err) {
        log("warn", "チャットの配置を整えられませんでした", err);
    }

    // 送信・編集の直前にプラグインがメッセージを書き換えられるようにする
    try {
        installMessageEvents();
    } catch (err) {
        log("error", "メッセージの送信の処理に組み込めませんでした", err);
    }
    // 送信の記録（送信が固まる件を調べるため。診断の「送信の記録」に出る）
    try {
        installSendTrace();
    } catch (err) {
        log("error", "送信の記録を始められませんでした", err);
    }

    // Discord の「設定」の一覧に Nexcord の入口を作る（設定でオフにできる）
    if (getSettings().settingsEntry) {
        try {
            installSettingsEntry();
        } catch (err) {
            log("error", "Discord の設定に入口を作れませんでした", err);
        }
    }

    // tweak（復旧メニュー）から呼べる操作
    registerBridge({
        openSettings: () => openSettings(),
        closeSettings: () => closeSettings(),
        showDiagnostics: () => showDiagnostics(native),
        onNativeResult: (id: unknown, result: unknown) => handleNativeResult(id, result),
        onNativeEvent: (name: unknown, payload: unknown) => emitNativeEvent(name, payload)
    });

    const enabled = (p: (typeof plugins)[number]) => getSettings().plugins[p.name]?.enabled ?? !!p.enabledByDefault;
    const failed = plugins.filter(p => enabled(p) && !startPlugin(p));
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

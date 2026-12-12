/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Nexus Inc. NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// NexcordTweak が Discord 本体の JS より先にこのファイルを実行する。

import { startPlugin } from "./api/plugins";
import { t } from "./i18n";
import { log, recentLogs } from "./logger";
import { plugins } from "./plugins";

declare const NEXCORD_VERSION: string;

/** NexcordTweak が前置きで渡す情報（tweak/Sources/Loader.m の NXPreamble） */
interface NativeInfo {
    tweakVersion: string;
    safeMode: boolean;
    safeReason: "" | "manual" | "crashes";
    bundleSource: string;
    directory: string;
}

const native = (globalThis as { __NEXCORD_NATIVE__?: NativeInfo; }).__NEXCORD_NATIVE__;

const nexcord = {
    version: NEXCORD_VERSION,
    native,
    plugins,
    t,
    recentLogs
};

(globalThis as { nexcord?: typeof nexcord; }).nexcord = nexcord;

const failed = plugins.filter(p => p.enabledByDefault && !startPlugin(p));
log("info", t("boot.loaded", { version: NEXCORD_VERSION }), native ? `tweak ${native.tweakVersion} / ${native.bundleSource}` : "tweak なし");
if (failed.length) log("warn", t("boot.pluginFailed", { count: failed.length }));

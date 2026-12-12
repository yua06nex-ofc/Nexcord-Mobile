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

const nexcord = {
    version: NEXCORD_VERSION,
    plugins,
    t,
    recentLogs
};

(globalThis as { nexcord?: typeof nexcord; }).nexcord = nexcord;

const failed = plugins.filter(p => p.enabledByDefault && !startPlugin(p));
log("info", t("boot.loaded", { version: NEXCORD_VERSION }));
if (failed.length) log("warn", t("boot.pluginFailed", { count: failed.length }));

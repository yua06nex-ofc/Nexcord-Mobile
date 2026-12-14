/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Nexus Inc. NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import type { PluginDef } from "../api/plugins";
import ClearURLs from "./clearURLs";
import MireiAI from "./mireiAI";
import NexcordNotifyRules from "./nexcordNotifyRules";
import NoNitroUpsell from "./noNitroUpsell";
import NexcordShield from "./nexcordShield";
import Signature from "./signature";
import SilentTyping from "./silentTyping";
import TalkInReverse from "./talkInReverse";
import Unindent from "./unindent";
import WriteUpperCase from "./writeUpperCase";

// 移植したプラグインをここに並べる。順番は計画書（Nexcord リポジトリの docs/nexcord-ios.md）の段階 2・3 に従う。
// Nexcord 独自のものを先に、あとは名前順。
export const plugins: PluginDef[] = [
    NexcordShield,
    MireiAI,
    NexcordNotifyRules,
    ClearURLs,
    NoNitroUpsell,
    Signature,
    SilentTyping,
    TalkInReverse,
    Unindent,
    WriteUpperCase
];

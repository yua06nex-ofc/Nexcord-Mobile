/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import type { PluginDef } from "../api/plugins";
import AnonymiseFileNames from "./anonymiseFileNames";
import BetterSessions from "./betterSessions";
import CallTimer from "./callTimer";
import ClearURLs from "./clearURLs";
import FixImagesQuality from "./fixImagesQuality";
import KeywordNotify from "./keywordNotify";
import MessageLatency from "./messageLatency";
import MireiAI from "./mireiAI";
import NexcordLite from "./nexcordLite";
import NexcordNoPromos from "./nexcordNoPromos";
import NexcordNavigator from "./nexcordNavigator";
import NexcordNotifyRules from "./nexcordNotifyRules";
import NexcordProfiles from "./nexcordProfiles";
import NexcordPcSync from "./pcSync";
import NexcordShield from "./nexcordShield";
import NexcordTabBar from "./nexcordTabBar";
import NoNitroUpsell from "./noNitroUpsell";
import PlatformIndicators from "./platformIndicators";
import ReverseImageSearch from "./reverseImageSearch";
import RoleColorEverywhere from "./roleColorEverywhere";
import ShowMeYourName from "./showMeYourName";
import Signature from "./signature";
import SilentTyping from "./silentTyping";
import TalkInReverse from "./talkInReverse";
import Timezones from "./timezones";
import Translate from "./translate";
import Unindent from "./unindent";
import ViewRaw from "./viewRaw";
import WriteUpperCase from "./writeUpperCase";

// 移植したプラグインをここに並べる。Nexcord 独自のものを先に、あとは名前順。
export const plugins: PluginDef[] = [
    NexcordShield,
    NexcordTabBar,
    MireiAI,
    NexcordLite,
    NexcordNoPromos,
    NexcordNavigator,
    NexcordNotifyRules,
    NexcordProfiles,
    NexcordPcSync,
    AnonymiseFileNames,
    BetterSessions,
    CallTimer,
    ClearURLs,
    FixImagesQuality,
    KeywordNotify,
    MessageLatency,
    NoNitroUpsell,
    PlatformIndicators,
    ReverseImageSearch,
    RoleColorEverywhere,
    ShowMeYourName,
    Signature,
    SilentTyping,
    TalkInReverse,
    Timezones,
    Translate,
    Unindent,
    ViewRaw,
    WriteUpperCase
];

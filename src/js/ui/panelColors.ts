/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Nexus Inc. NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// Nexcord の画面の色。選んだテーマに合わせて、SettingsPanel が描くたびに塗り直す（Discord の色のままなら Nexcord の紺）。
// プラグインの画面からも使うので、SettingsPanel とは別のファイルに置く（読み込みが輪にならないように）。

export const COLORS = { base: "#0f1530", card: "#18203f", border: "#26305a", accent: "#6f86ff", text: "#f2f3f5", muted: "#a3abc8", danger: "#f0475a" };

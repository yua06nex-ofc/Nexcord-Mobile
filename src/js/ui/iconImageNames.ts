/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// アイコンの PNG の予備（iconImages.ts）の決まり。scripts/icons/build.mts と icons.tsx の両方で使う。

/** PNG の大きさ（24 の升目の 3 倍） */
export const ICON_IMAGE_SIZE = 72;
/** ふだんの線の太さ（icons.tsx の既定と同じ） */
export const REST_ICON_WIDTH = 1.7;
/** 太い線の版の太さ。strokeWidth を 2 以上にして使うアイコンにだけ作る */
export const BOLD_ICON_WIDTH = 2.4;
export const BOLD_ICONS = ["close", "check", "chevron", "back", "down", "plus"] as const;

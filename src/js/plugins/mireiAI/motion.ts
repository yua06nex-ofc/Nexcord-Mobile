/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// Mirei AI のボタンとバーの動きの数字（テストしやすいように画面から分けた）

/** キーボードが出ていないときの、ボタンの画面の下からの位置（入力欄とホームバーの上） */
export const BUTTON_BOTTOM = 104;
/** キーボードの上から、ボタンまでの高さ（入力欄の分） */
const ABOVE_KEYBOARD = 64;

/** キーボードの高さに合わせて、ボタンを上へずらす量（下向きが正なので負の数） */
export function buttonShift(keyboardHeight: number) {
    if (!(keyboardHeight > 0)) return 0;
    return Math.min(0, BUTTON_BOTTOM - (keyboardHeight + ABOVE_KEYBOARD));
}

/** 答えを 1 文字ずつ出すとき、25 ミリ秒ごとに増やす文字数（Windows 版と同じく 1.5 秒ほどで出し切る） */
export function typewriterStep(length: number) {
    return Math.max(2, Math.ceil(length / 60));
}

export type MireiState = "idle" | "thinking" | "replying";

export const STATE_CAPTIONS: Record<MireiState, string> = {
    idle: "メッセージをどうぞ。",
    thinking: "考えています…",
    replying: "返信を書いています。"
};

/** ボタンを画面の右端へしまったときに、右へずらす量（左の取っ手と雲の端だけが見える） */
export const TUCK_SHIFT = 44;

/**
 * ボタンから指を離したときにどうするか。
 * "tap"：ほとんど動かしていない（押した）。true：端へしまう。false：出す。
 * 速くはらった向きを先に見て、ゆっくりなら半分より右にあるかで決める。
 */
export function decideTuck(wasTucked: boolean, dx: number, dy: number, vx: number): "tap" | boolean {
    if (Math.abs(dx) < 6 && Math.abs(dy) < 6) return "tap";
    if (vx > 0.35) return true;
    if (vx < -0.35) return false;
    const position = (wasTucked ? TUCK_SHIFT : 0) + dx;
    return position > TUCK_SHIFT / 2;
}

/** 指に合わせて動かすときの位置（行きすぎないように止める） */
export function dragPosition(wasTucked: boolean, dx: number) {
    return Math.min(TUCK_SHIFT + 8, Math.max(-12, (wasTucked ? TUCK_SHIFT : 0) + dx));
}

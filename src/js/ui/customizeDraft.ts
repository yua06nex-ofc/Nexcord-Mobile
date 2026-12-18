/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// カスタマイズの下書き。画面で選んだものはまずここに置き、プレビューだけを変える。
// 下の帯の「保存」で設定に書いて Discord を再読み込みし、「もどす」で捨てる（Nexcord-Settings-Kit と同じ形）。
// 下書きは画面を閉じても消えない（もう一度開いたとき、続きから）。

import { updateSettings } from "../api/settings";
import { currentAppIcon, setAppIcon } from "../native/appIcon";
import { deleteLocalImage, isLocalImage } from "../native/media";
import { themeSettings, type ThemeSettings } from "../theme";
import { imageActive } from "../theme/extras";
import { backgroundMode, type BackgroundMode, modePatch, usesPhoto } from "./customizeModel";

let patch: Partial<ThemeSettings> = {};
let icon: string | null = null;
let status = "";
let saving = false;
const listeners = new Set<() => void>();

function emit() {
    for (const listener of [...listeners]) {
        try { listener(); } catch { }
    }
}

export function onDraftChange(listener: () => void) {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** 保存した設定に下書きを重ねたもの（画面とプレビューはこれを見る） */
export function draftTheme(): ThemeSettings {
    return { ...themeSettings(), ...patch };
}

/** 選んでいるアプリのアイコン（下書きがなければ、いまのアイコン） */
export function draftIcon() {
    return icon ?? currentAppIcon();
}

/** 下書きに重ねる。保存した値と同じになったものは下書きから外す */
export function pickDraft(next: Partial<ThemeSettings>) {
    const saved = themeSettings() as unknown as Record<string, unknown>;
    const merged: Record<string, unknown> = { ...patch, ...next };
    for (const key of Object.keys(merged)) if (same(merged[key], saved[key])) delete merged[key];
    patch = merged as Partial<ThemeSettings>;
    status = "";
    emit();
}

export function pickIcon(id: string) {
    icon = id === currentAppIcon() ? null : id;
    status = "";
    emit();
}

/** 下書きで変えた設定の名前 */
export function changedKeys() {
    const saved = themeSettings() as unknown as Record<string, unknown>;
    return Object.keys(patch).filter(key => !same((patch as Record<string, unknown>)[key], saved[key]));
}

export function hasDraft() {
    return changedKeys().length > 0 || (icon != null && icon !== currentAppIcon());
}

/** 下の帯に出す言葉 */
export function draftStatus() {
    if (status) return status;
    if (saving) return "保存しています…";
    if (usesPhoto(draftMode()) && !imageActive(draftTheme())) return "写真を選んでください";
    return hasDraft() ? "未保存の変更があります" : "保存した設定を使っています";
}

/** 背景の種類で選んだもの（写真を選んだが、まだ写真がないときも「写真」のままにするため） */
let chosenMode: BackgroundMode | "" = "";

/** いま選んでいる背景の種類 */
export function draftMode(): BackgroundMode {
    return chosenMode || backgroundMode(draftTheme());
}

export function pickMode(mode: BackgroundMode) {
    chosenMode = mode;
    pickDraft(modePatch(mode, draftTheme()));
}

export function isSaving() {
    return saving;
}

/** 下書きのあいだに足した、端末の写真（もどすときに消す） */
function addedLocalImages() {
    const saved = new Set(themeSettings().images);
    return (patch.images ?? []).filter(ref => isLocalImage(ref) && !saved.has(ref));
}

/** 下書きのあいだに外した、端末の写真（保存したときに消す） */
function removedLocalImages() {
    if (!patch.images) return [];
    const kept = new Set(patch.images);
    return themeSettings().images.filter(ref => isLocalImage(ref) && !kept.has(ref));
}

/** 下書きを捨てる */
export function discardDraft() {
    if (!hasDraft()) return;
    for (const ref of addedLocalImages()) deleteLocalImage(ref);
    patch = {};
    icon = null;
    chosenMode = "";
    status = "保存した設定に戻しました";
    emit();
}

export interface SaveResult {
    /** テーマが変わったので、Discord の再読み込みが要る */
    reload: boolean;
    /** アイコンを替えられなかった理由 */
    iconError?: string;
}

/** 下書きを設定に書く。アイコンは tweak に替えてもらう（iOS の確認が出る） */
export async function saveDraft(): Promise<SaveResult> {
    if (saving) return { reload: false };
    saving = true;
    emit();
    const result: SaveResult = { reload: false };
    try {
        if (changedKeys().length) {
            const removed = removedLocalImages();
            const next = { ...themeSettings(), ...patch };
            updateSettings(s => { s.theme = next; });
            for (const ref of removed) deleteLocalImage(ref);
            result.reload = true;
        }
        patch = {};
        if (icon != null && icon !== currentAppIcon()) {
            const changed = await setAppIcon(icon);
            if (!changed.ok) result.iconError = changed.error || "不明なエラー";
        }
        icon = null;
        chosenMode = "";
        status = result.iconError ? `アイコンを替えられませんでした（${result.iconError}）` : result.reload ? "保存しました。Discord を再読み込みします" : "保存しました";
    } finally {
        saving = false;
        emit();
    }
    return result;
}

/** 試験用 */
export function resetDraftForTesting() {
    patch = {};
    icon = null;
    status = "";
    saving = false;
    chosenMode = "";
    listeners.clear();
}

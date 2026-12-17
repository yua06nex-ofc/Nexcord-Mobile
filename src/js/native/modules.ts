/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// iOS 側のネイティブモジュール（TurboModule）を名前で取り出す。
// React Native の版によって入口の名前が違うので、順に試す。

type NativeModule = Record<string, unknown>;

interface ModuleGlobals {
    __turboModuleProxy?: (name: string) => NativeModule | null | undefined;
    nativeModuleProxy?: Record<string, NativeModule | undefined>;
}

export interface FoundModule {
    module: NativeModule;
    via: "turboModuleProxy" | "nativeModuleProxy";
}

const cache = new Map<string, FoundModule | null>();

export function getNativeModule(name: string): FoundModule | null {
    if (cache.has(name)) return cache.get(name)!;

    const g = globalThis as ModuleGlobals;
    let found: FoundModule | null = null;
    try {
        const viaTurbo = g.__turboModuleProxy?.(name);
        if (viaTurbo) found = { module: viaTurbo, via: "turboModuleProxy" };
    } catch { }
    if (!found) {
        try {
            const viaProxy = g.nativeModuleProxy?.[name];
            if (viaProxy) found = { module: viaProxy, via: "nativeModuleProxy" };
        } catch { }
    }

    cache.set(name, found);
    return found;
}

/** 最初に見つかったものを返す */
export function getFirstNativeModule(...names: string[]) {
    for (const name of names) {
        const found = getNativeModule(name);
        if (found) return { name, ...found };
    }
    return null;
}

interface AlertManager {
    alertWithArgs(args: Record<string, unknown>, callback: (buttonKey: string | number, value?: string) => void): void;
}

/** iOS 標準のアラートを出す（React Native の AlertManager） */
export function showNativeAlert(title: string, message: string, buttons: string[], onPress?: (index: number) => void) {
    const alert = getNativeModule("AlertManager")?.module as AlertManager | undefined;
    if (typeof alert?.alertWithArgs !== "function") return false;
    alert.alertWithArgs({
        title,
        message,
        buttons: buttons.map((label, i) => ({ [String(i)]: label })),
        cancelButtonKey: "0"
    }, key => onPress?.(Number(key)));
    return true;
}

/** クリップボードにコピーする。使えたモジュール名を返す */
/** クリップボードの文字を読む（読めなければ null） */
export async function readClipboard(): Promise<string | null> {
    const found = getFirstNativeModule("RNCClipboard", "NativeClipboardModule", "Clipboard", "ClipboardManager");
    const getString = found?.module.getString;
    if (typeof getString !== "function") return null;
    try {
        const value = await getString.call(found!.module);
        return typeof value === "string" ? value : null;
    } catch {
        return null;
    }
}

export function copyToClipboard(text: string): string | null {
    const found = getFirstNativeModule("RNCClipboard", "NativeClipboardModule", "Clipboard", "ClipboardManager");
    const setString = found?.module.setString;
    if (typeof setString !== "function") return null;
    try {
        setString.call(found!.module, text);
        return found!.name;
    } catch {
        return null;
    }
}

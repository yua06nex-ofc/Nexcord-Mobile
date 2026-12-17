/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Windows 版 src/equicordplugins/nexcordProfiles/store.ts と src/api/SettingsSync/offline.ts の、
 * 設定の書き出し（snapshot）と取り込み（importSettings の deepMerge・isSafeObject）の移植。
 *
 * 形は Windows 版と行き来できるようにしてある：
 *   Windows 版の書き出し：{ settings: { plugins, …Vencord の設定 }, quickCss }
 *   iOS 版の書き出し　　：{ settings: { plugins }, mobile: { theme など iOS 版だけの設定 } }
 * Windows 版の取り込みは settings を深く重ねるだけなので、iOS 版の plugins だけが重なる（quickCss は変わらない）。
 * iOS 版の取り込みは、iOS 版にあるプラグインの設定と mobile だけを重ね、Windows 版だけの設定は持ち込まない
 * （持ち込むと、あとで iOS から書き出したときに古い値で Windows 版を上書きしてしまうため）。
 * どちらも、このプラグイン自身の設定（同期先・パスワード・使用中のプロファイル）は含めない。
 */

export const SELF = "NexcordProfiles";
/** 切り替える前の設定を自動で残すプロファイルの ID（Windows 版と同じ） */
export const PREVIOUS_ID = "previous";
export const PREVIOUS_NAME = "切り替え前の設定";
/** パスフレーズの最低の長さ（Windows 版と同じ） */
export const MIN_PASSPHRASE = 8;
/** プロファイル名の長さの上限（Windows 版の入力欄と同じ） */
export const NAME_MAX = 40;

/** 端末ごとの様子で、プロファイルや同期に入れないもの */
const DEVICE_KEYS = new Set(["plugins", "gradientApplied"]);
const UNSAFE_KEYS = ["__proto__", "constructor", "prototype"];

export interface Profile {
    id: string;
    name: string;
    savedAt: number;
    data: string;
}

type Obj = Record<string, any>;

const isPlainObject = (value: unknown): value is Obj => !!value && typeof value === "object" && !Array.isArray(value);

/** __proto__ などのキーを含まないか（Windows 版の isSafeObject と同じ） */
export function isSafeObject(obj: unknown, depth = 0): boolean {
    if (obj == null || typeof obj !== "object") return true;
    if (depth > 64) return false;
    for (const key of Object.keys(obj)) {
        if (UNSAFE_KEYS.includes(key)) return false;
        if (!isSafeObject((obj as Obj)[key], depth + 1)) return false;
    }
    return true;
}

/** source を target に深く重ねる（配列や値は置き換え。Windows 版の deepMerge と同じ） */
export function deepMerge<T extends Obj>(target: T, source: Obj): T {
    for (const key of Object.keys(source)) {
        if (UNSAFE_KEYS.includes(key)) continue;
        const value = source[key];
        if (isPlainObject(value)) {
            if (!isPlainObject(target[key])) (target as Obj)[key] = {};
            deepMerge(target[key], value);
        } else {
            (target as Obj)[key] = Array.isArray(value) ? JSON.parse(JSON.stringify(value)) : value;
        }
    }
    return target;
}

const clone = <T>(value: T): T => value === undefined ? value : JSON.parse(JSON.stringify(value));

/** 今の設定から、プロファイル・同期に入れる文字列を作る */
export function makeSnapshot(settings: Obj) {
    const plugins: Obj = isPlainObject(settings.plugins) ? clone(settings.plugins) : {};
    delete plugins[SELF];
    const mobile: Obj = {};
    for (const key of Object.keys(settings)) {
        if (DEVICE_KEYS.has(key) || settings[key] === undefined) continue;
        mobile[key] = clone(settings[key]);
    }
    return JSON.stringify({ settings: { plugins }, mobile });
}

export type ApplyResult = "ok" | "format";

/**
 * 書き出した文字列を、今の設定（target）に重ねる。
 * knownPlugins を渡すと、そこにあるプラグインの設定だけを重ねる（null なら全部）。
 */
export function applySnapshot(target: Obj, text: string, knownPlugins: ReadonlySet<string> | null = null): ApplyResult {
    let parsed: unknown;
    try {
        parsed = JSON.parse(text);
    } catch {
        return "format";
    }
    if (!isPlainObject(parsed) || !isSafeObject(parsed)) return "format";
    // Windows 版と同じく settings がないものは取り込まない
    if (!isPlainObject(parsed.settings)) return "format";

    const plugins = parsed.settings.plugins;
    if (isPlainObject(plugins)) {
        if (!isPlainObject(target.plugins)) target.plugins = {};
        for (const name of Object.keys(plugins)) {
            const value = plugins[name];
            if (name === SELF || UNSAFE_KEYS.includes(name) || !isPlainObject(value)) continue;
            if (knownPlugins && !knownPlugins.has(name)) continue;
            target.plugins[name] = deepMerge(isPlainObject(target.plugins[name]) ? { ...target.plugins[name] } : {}, value);
        }
    }

    const mobile = parsed.mobile;
    if (isPlainObject(mobile)) {
        for (const key of Object.keys(mobile)) {
            if (DEVICE_KEYS.has(key) || UNSAFE_KEYS.includes(key)) continue;
            const value = mobile[key];
            target[key] = isPlainObject(value) ? deepMerge(isPlainObject(target[key]) ? { ...target[key] } : {}, value) : clone(value);
        }
    }
    return "ok";
}

/** 保存されていた一覧を読む（形の合わないものは捨てる） */
export function parseProfiles(raw: unknown): Profile[] {
    let value = raw;
    if (typeof raw === "string") {
        try { value = JSON.parse(raw); } catch { return []; }
    }
    if (!Array.isArray(value)) return [];
    return value.filter((p): p is Profile => isPlainObject(p)
        && typeof p.id === "string" && !!p.id
        && typeof p.name === "string"
        && typeof p.savedAt === "number"
        && typeof p.data === "string");
}

export function newProfileId(now = Date.now()) {
    return `${now.toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

/** 同じ ID があれば置き換え、なければ最後に足す */
export function upsertProfile(list: readonly Profile[], profile: Profile) {
    return list.some(p => p.id === profile.id) ? list.map(p => p.id === profile.id ? profile : p) : [...list, profile];
}

export function renameProfile(list: readonly Profile[], id: string, name: string) {
    const clean = name.trim().slice(0, NAME_MAX);
    if (!clean) return [...list];
    return list.map(p => p.id === id ? { ...p, name: clean } : p);
}

export function removeProfile(list: readonly Profile[], id: string) {
    return list.filter(p => p.id !== id);
}

/** 「2026/12/14 09:05」の形（Windows 版の moment の YYYY/MM/DD HH:mm と同じ） */
export function formatTime(ms: number) {
    const d = new Date(ms);
    if (Number.isNaN(d.getTime())) return "";
    const two = (n: number) => String(n).padStart(2, "0");
    return `${d.getFullYear()}/${two(d.getMonth() + 1)}/${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}`;
}

/** 書き出すファイルの名前（Windows 版と同じ nexcord-settings-YYYY-MM-DD.nxsync） */
export function syncFileName(ms: number) {
    const d = new Date(ms);
    const two = (n: number) => String(n).padStart(2, "0");
    return `nexcord-settings-${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}.nxsync`;
}

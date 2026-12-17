/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import strings from "./strings.json";

// 形式は Windows 版の src/nexcord/i18n/locales/core.json と同じ（キー → { ja, en }）。
type Locale = "ja" | "en";
type Strings = Record<string, Partial<Record<Locale, string>>>;

let locale: Locale = "ja";

export function setLocale(value: Locale) {
    locale = value;
}

export function t(key: string, vars?: Record<string, string | number>) {
    const entry = (strings as Strings)[key];
    let text = entry?.[locale] ?? entry?.ja ?? key;
    if (vars) for (const [name, value] of Object.entries(vars)) text = text.split(`{${name}}`).join(String(value));
    return text;
}

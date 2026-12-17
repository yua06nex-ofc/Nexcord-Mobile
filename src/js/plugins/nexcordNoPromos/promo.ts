/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// どのお知らせ（DismissibleContent）が宣伝かを見分ける。Windows 版 nexcordNoPromos と同じ名前の決まり。

/** 名前にこの言葉を含むお知らせは、宣伝や新機能の売り込みとして隠す */
export const PROMO = /PREMIUM|NITRO|UPSELL|BOOST|GIFT|SHOP|COLLECTIBLE|THEME|PERK|PROMO|MARKETING|REFERRAL|TRIAL|SUBSCRIPTION|DECORATION|PROFILE_EFFECT|PROFILE_FRAME|NAMEPLATE|GAME_SERVER|NITRO_DROP|VIRTUAL_CURRENCY|ORB_|POWERUP|BOGO|LOOTBOX|CHECKOUT|PRICING|CASH_APP|CHURN|WINBACK|APP_ICON|DISPLAY_NAME_STYLES|BADGE_CUSTOMIZATION/;

export type ContentNames = Record<string | number, unknown>;

/** Discord のお知らせの一覧（数字 → 名前の逆引きがあるもの）か */
export function isContentEnum(value: unknown): value is ContentNames {
    if (!value || typeof value !== "object") return false;
    const o = value as ContentNames;
    const id = o.CLIENT_THEMES_COACHMARK;
    return typeof id === "number" && o[id] === "CLIENT_THEMES_COACHMARK";
}

/** モジュールの exports から、お知らせの一覧を取り出す */
export function contentEnumOf(exports: unknown): ContentNames | undefined {
    if (!exports || typeof exports !== "object") return undefined;
    const e = exports as Record<string, unknown>;
    for (const candidate of [e, e.DismissibleContent, e.default]) {
        try {
            if (isContentEnum(candidate)) return candidate;
        } catch { }
    }
    return undefined;
}

export function isPromo(names: ContentNames | undefined, content: unknown) {
    if (!names || typeof content !== "number") return false;
    const name = names[content];
    return typeof name === "string" && PROMO.test(name);
}

/**
 * お知らせの候補の並びから宣伝を外す。同じ中身の並びには同じ配列を返す
 * （React の依存の比較で、毎回違う配列にならないように）。外すものがなければ元の配列を返す。
 */
export function createFilter(onHidden?: (name: string) => void) {
    const cache = new Map<string, readonly unknown[]>();
    return (names: ContentNames | undefined, contents: unknown): unknown => {
        if (!names || !Array.isArray(contents) || !contents.some(c => isPromo(names, c))) return contents;
        const key = contents.join(",");
        let kept = cache.get(key);
        if (!kept) {
            kept = contents.filter(c => {
                if (!isPromo(names, c)) return true;
                onHidden?.(String(names[c as number]));
                return false;
            });
            if (cache.size > 500) cache.clear();
            cache.set(key, kept);
        }
        return kept;
    };
}

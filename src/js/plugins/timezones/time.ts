/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Windows 版 src/equicordplugins/timezones（Vencord, GPL-3.0-or-later）の、時刻と時間帯の処理。
 * 画面や Discord の中身に頼らない部分だけをここに分けた（テストのため）。
 * Hermes の Intl は版によって足りないものがあるので、どれも失敗したら控えめな表示に切り替える。
 */

/** Intl.supportedValuesOf が使えないときの時間帯の一覧（よく使うもの） */
export const COMMON_TIMEZONES = [
    "Pacific/Honolulu", "America/Anchorage", "America/Los_Angeles", "America/Vancouver", "America/Denver", "America/Phoenix",
    "America/Chicago", "America/Mexico_City", "America/New_York", "America/Toronto", "America/Halifax", "America/Bogota",
    "America/Lima", "America/Santiago", "America/Sao_Paulo", "America/Argentina/Buenos_Aires", "Atlantic/Reykjavik",
    "Europe/London", "Europe/Dublin", "Europe/Lisbon", "Europe/Paris", "Europe/Berlin", "Europe/Madrid", "Europe/Rome",
    "Europe/Amsterdam", "Europe/Brussels", "Europe/Zurich", "Europe/Stockholm", "Europe/Oslo", "Europe/Warsaw",
    "Europe/Prague", "Europe/Vienna", "Europe/Athens", "Europe/Helsinki", "Europe/Kyiv", "Europe/Istanbul", "Europe/Moscow",
    "Africa/Cairo", "Africa/Johannesburg", "Africa/Lagos", "Africa/Nairobi", "Asia/Dubai", "Asia/Tehran", "Asia/Karachi",
    "Asia/Kolkata", "Asia/Kathmandu", "Asia/Dhaka", "Asia/Bangkok", "Asia/Jakarta", "Asia/Ho_Chi_Minh", "Asia/Singapore",
    "Asia/Kuala_Lumpur", "Asia/Manila", "Asia/Hong_Kong", "Asia/Shanghai", "Asia/Taipei", "Asia/Seoul", "Asia/Tokyo",
    "Australia/Perth", "Australia/Adelaide", "Australia/Brisbane", "Australia/Sydney", "Australia/Melbourne",
    "Pacific/Guam", "Pacific/Auckland", "UTC"
];

/** 時間帯の一覧（使えれば Intl.supportedValuesOf、なければよく使うもの） */
export function listTimezones(): string[] {
    try {
        const values = (Intl as any).supportedValuesOf?.("timeZone");
        if (Array.isArray(values) && values.length) return values.includes("UTC") ? values : [...values, "UTC"];
    } catch { }
    return COMMON_TIMEZONES.slice();
}

/** 時間帯の名前として使えるか */
export function isValidTimezone(timezone: unknown): timezone is string {
    if (typeof timezone !== "string" || !timezone) return false;
    try {
        new Intl.DateTimeFormat("en-US", { timeZone: timezone }).format(0);
        return true;
    } catch {
        return false;
    }
}

/** この端末の時間帯（Windows 版の getSystemTimezone） */
export function systemTimezone(): string {
    try {
        return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
    } catch {
        return "UTC";
    }
}

/** その時間帯での時刻を文字にする（Windows 版の getTime）。失敗したら null */
export function formatInZone(timezone: string, timestamp: number, options: Intl.DateTimeFormatOptions, locale: string | undefined, twentyFourHour: boolean): string | null {
    try {
        return new Intl.DateTimeFormat(locale, { hour12: !twentyFourHour, timeZone: timezone, ...options }).format(new Date(timestamp));
    } catch {
        try {
            return new Intl.DateTimeFormat(undefined, { hour12: !twentyFourHour, timeZone: timezone, ...options }).format(new Date(timestamp));
        } catch {
            return null;
        }
    }
}

/** 時間帯の短い名前（JST や GMT+9 など。Windows 版の getTimezoneAbbreviation）。失敗したら "" */
export function zoneAbbreviation(timezone: string, timestamp: number, locale?: string): string {
    try {
        const parts = new Intl.DateTimeFormat(locale, { timeZone: timezone, timeZoneName: "short" }).formatToParts(new Date(timestamp));
        return parts.find(part => part.type === "timeZoneName")?.value ?? "";
    } catch {
        return "";
    }
}

/** 世界協定時刻からのずれ（分）。読めなければ null */
export function offsetMinutes(timezone: string, timestamp: number): number | null {
    try {
        const parts = new Intl.DateTimeFormat("en-US", {
            timeZone: timezone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit"
        } as Intl.DateTimeFormatOptions).formatToParts(new Date(timestamp));
        const get = (type: string) => Number(parts.find(p => p.type === type)?.value);
        const hour = get("hour") % 24;
        const asUTC = Date.UTC(get("year"), get("month") - 1, get("day"), hour, get("minute"));
        if (!Number.isFinite(asUTC)) return null;
        const base = Math.floor(timestamp / 60000) * 60000;
        return Math.round((asUTC - base) / 60000);
    } catch {
        return null;
    }
}

/** 「UTC+9」「UTC−3:30」のような書き方 */
export function formatOffset(minutes: number | null): string {
    if (minutes === null) return "";
    if (minutes === 0) return "UTC±0";
    const sign = minutes > 0 ? "+" : "−";
    const abs = Math.abs(minutes);
    const h = Math.floor(abs / 60), m = abs % 60;
    return `UTC${sign}${h}${m ? `:${String(m).padStart(2, "0")}` : ""}`;
}

/** 一覧に出す「Asia/Tokyo（UTC+9）」 */
export function timezoneLabel(timezone: string, timestamp: number) {
    const offset = formatOffset(offsetMinutes(timezone, timestamp));
    return offset ? `${timezone}（${offset}）` : timezone;
}

/** 検索の言葉で時間帯を絞る（大文字と小文字、空白と「_」を区別しない） */
export function filterTimezones(list: string[], query: string): string[] {
    const q = query.trim().toLowerCase().replace(/\s+/g, "_");
    if (!q) return list;
    return list.filter(tz => tz.toLowerCase().includes(q));
}

export interface ResolveOptions {
    useDatabase: boolean;
    preferDatabaseOverLocal: boolean;
}

/** その人の時間帯を決める（Windows 版の resolveUserTimezone と同じ順） */
export function resolveTimezone(userId: string, local: Record<string, string | null | undefined>, database: Record<string, string | null | undefined>, options: ResolveOptions): string | null {
    const localTimezone = local[userId] ?? null;
    const shouldUseDatabase = options.useDatabase && (options.preferDatabaseOverLocal || !localTimezone);
    if (shouldUseDatabase) return database[userId] ?? localTimezone;
    return localTimezone;
}

export interface DisplayOptions {
    twentyFourHour: boolean;
    showTimezoneInfo: boolean;
    showLocalTimezone: boolean;
    locale?: string;
}

export interface Display {
    /** 時刻だけ（15:04 など） */
    time: string;
    /** 札に出す文字（時刻と時間帯の名前、または「現地」） */
    label: string;
    /** 曜日と日付も入れた長い書き方 */
    long: string;
    /** 自分と同じ時間帯か */
    isLocal: boolean;
}

/** その人の今の時刻の表示（Windows 版の TimestampComponent の、プロフィールの表示と同じ決め方） */
export function describeTime(timezone: string, now: number, systemTz: string, options: DisplayOptions): Display {
    const time = formatInZone(timezone, now, { hour: "numeric", minute: "numeric" }, options.locale, options.twentyFourHour) ?? "--:--";
    let label = time;
    let isLocal = false;
    if (options.showTimezoneInfo) {
        isLocal = timezone === systemTz && !options.showLocalTimezone;
        if (isLocal) label = "現地";
        else label = `${time} ${zoneAbbreviation(timezone, now, options.locale) || timezone}`;
    }
    const long = formatInZone(timezone, now, { weekday: "long", year: "numeric", month: "long", day: "numeric", hour: "numeric", minute: "numeric" }, options.locale, options.twentyFourHour) ?? time;
    return { time, label, long: isLocal ? `${long}（自分と同じ時間帯）` : long, isLocal };
}

/** データベースの一覧（{ ユーザー ID: { timezone } }）を、ユーザー ID と時間帯の組にする */
export function parseDatabaseList(json: unknown): Record<string, string | null> {
    const out: Record<string, string | null> = {};
    if (!json || typeof json !== "object") return out;
    for (const [id, value] of Object.entries(json as Record<string, any>)) {
        if (!/^\d{5,25}$/.test(id)) continue;
        const tz = value?.timezone;
        out[id] = typeof tz === "string" && tz ? tz : null;
    }
    return out;
}

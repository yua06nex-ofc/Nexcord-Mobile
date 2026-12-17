/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Windows 版 src/plugins/platformIndicators（Vencord, GPL-3.0-or-later）の、端末の判定。
 */

/** 端末ごとの印。Windows 版の絵の代わりに絵文字を使う（iPhone のチャットには絵を足せないため） */
export const PLATFORM_MARKS: Record<string, string> = {
    desktop: "🖥️",
    mobile: "📱",
    web: "🌐",
    embedded: "🎮",
    vr: "🥽"
};

const ORDER = ["desktop", "mobile", "web", "embedded", "vr"];

/** 端末ごとの状態（{ desktop: "online", mobile: "idle" } など）から、名前の後ろに付ける印を作る */
export function platformMarks(clientStatus: unknown): string {
    if (!clientStatus || typeof clientStatus !== "object") return "";
    const platforms = Object.keys(clientStatus as object).filter(platform => {
        const status = (clientStatus as Record<string, unknown>)[platform];
        return typeof status === "string" && status !== "offline" && platform !== "unknown";
    });
    platforms.sort((a, b) => {
        const ia = ORDER.indexOf(a), ib = ORDER.indexOf(b);
        return (ia === -1 ? ORDER.length : ia) - (ib === -1 ? ORDER.length : ib);
    });
    // 知らない端末は、Windows 版と同じくパソコンの印にする
    return Array.from(new Set(platforms.map(platform => PLATFORM_MARKS[platform] ?? PLATFORM_MARKS.desktop))).join("");
}

interface Session {
    status?: unknown;
    clientInfo?: { client?: unknown; };
}

const rank = (status: unknown) => status === "online" ? 2 : status === "idle" ? 1 : 0;

/**
 * 自分の端末ごとの状態を、ログイン中のセッションの一覧から作る（Windows 版の useEnsureOwnStatus と同じ考え）。
 * 同じ端末に複数あるときは、オンライン ＞ 退席中 ＞ そのほか の順に強いほうを使う。
 */
export function ownClientStatus(sessions: unknown): Record<string, string> {
    const result: Record<string, string> = {};
    if (!sessions || typeof sessions !== "object") return result;
    const list = Object.values(sessions as Record<string, Session>).filter(s => !!s && typeof s === "object");
    list.sort((a, b) => rank(a.status) - rank(b.status));
    for (const session of list) {
        const client = session.clientInfo?.client;
        if (typeof client !== "string" || client === "unknown" || typeof session.status !== "string") continue;
        result[client] = session.status;
    }
    return result;
}

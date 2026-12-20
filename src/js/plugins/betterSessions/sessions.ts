/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Windows 版 src/plugins/betterSessions（Vencord, GPL-3.0-or-later）の、ログインしている端末（セッション）の処理。
 * 画面や Discord の中身に頼らない部分だけをここに分けた（テストのため）。
 */

export interface ClientInfo {
    os: string;
    platform: string;
    location: string;
}

export interface Session {
    id_hash: string;
    /** 最後に使われたおおよその日時（Discord の API では ISO 形式の文字） */
    approx_last_used_time: string | Date;
    client_info: ClientInfo;
}

/** 端末ごとに覚えておくこと（Windows 版の savedSessionsCache の中身と同じ） */
export interface SavedSession {
    name: string;
    isNew: boolean;
}

export type SavedSessions = Record<string, SavedSession>;

/** 名前を付けていないときの名前（Windows 版の getDefaultName） */
export function defaultSessionName(info: Partial<ClientInfo> | undefined) {
    return `${info?.os || "不明"} · ${info?.platform || "不明"}`;
}

/** 一覧に出す名前。自分で付けた名前には「*」を付ける（Windows 版と同じ） */
export function sessionTitle(session: Session, saved: SavedSessions) {
    const name = saved[session.id_hash]?.name;
    return name ? `${name}*` : defaultSessionName(session.client_info);
}

/** OS ごとの色（Windows 版の GetOsColor）。"" なら決まった色なし */
export function osColor(os: string) {
    switch (os) {
        case "Windows Mobile":
        case "Windows":
            return "#55a6ef";
        case "Linux":
            return "#cdcd31";
        case "Android":
            return "#7bc958";
        case "Mac OS X":
        case "iOS":
            return "";
        case "Horizon OS":
            return "#0081fb";
        default:
            return "#f3799a";
    }
}

/** 保存されていたものを、正しい形だけ取り出す */
export function readSaved(raw: unknown): SavedSessions {
    const out: SavedSessions = {};
    if (!raw || typeof raw !== "object") return out;
    for (const [hash, value] of Object.entries(raw as Record<string, any>)) {
        if (!value || typeof value !== "object") continue;
        out[hash] = { name: typeof value.name === "string" ? value.name : "", isNew: value.isNew === true };
    }
    return out;
}

/** API の答えから、正しい形のセッションだけ取り出す */
export function readSessions(body: unknown): Session[] {
    const list = (body as { user_sessions?: unknown; } | null)?.user_sessions;
    if (!Array.isArray(list)) return [];
    return list.filter((s): s is Session => !!s && typeof s === "object" && typeof (s as Session).id_hash === "string" && !!(s as Session).client_info);
}

/**
 * 取ってきた一覧と覚えている一覧を比べる（Windows 版の checkNewSessions）。
 * 初めて見る端末は「新しい」として足し、fresh に入れる。
 * firstRun（まだ何も覚えていない）のときは、今ある端末をすべて知っているものとして覚えるだけにする
 * （Windows 版は最初の起動で全部の端末を通知してしまうため）。
 * 一覧から消えた端末は忘れる（Windows 版が設定を閉じたときにしていること）。
 */
export function diffSessions(saved: SavedSessions, sessions: Session[], firstRun: boolean): { next: SavedSessions; fresh: Session[]; } {
    const next: SavedSessions = {};
    const fresh: Session[] = [];
    for (const session of sessions) {
        const known = saved[session.id_hash];
        if (known) {
            next[session.id_hash] = known;
        } else {
            next[session.id_hash] = { name: "", isNew: !firstRun };
            if (!firstRun) fresh.push(session);
        }
    }
    // 一覧が空のとき（取り損ねたとき）は、何も忘れない
    if (!sessions.length) return { next: { ...saved }, fresh };
    return { next, fresh };
}

/** すべて見たことにする（「新しい」の印を消す） */
export function markAllSeen(saved: SavedSessions): SavedSessions {
    const next: SavedSessions = {};
    for (const [hash, value] of Object.entries(saved)) next[hash] = { ...value, isNew: false };
    return next;
}

/** 日時を「2026/12/14 13:05」のように出す。読めなければ "" */
export function formatSessionTime(value: string | Date | undefined): string {
    const t = value instanceof Date ? value : typeof value === "string" ? new Date(value) : null;
    if (!t || Number.isNaN(t.getTime())) return "";
    const pad = (n: number) => String(n).padStart(2, "0");
    return `${t.getFullYear()}/${t.getMonth() + 1}/${t.getDate()} ${pad(t.getHours())}:${pad(t.getMinutes())}`;
}

/** 端末の種類を、ふだんの言葉にする（Discord の client_info.os） */
export function deviceLabel(info: Partial<ClientInfo> | undefined) {
    const os = info?.os ?? "";
    const platform = info?.platform ?? "";
    if (os === "iOS") return /ipad/i.test(platform) ? "iPad" : "iPhone";
    if (os === "Android") return "Android";
    if (os === "Windows" || os === "Windows Mobile") return "Windows の PC";
    if (os === "Mac OS X" || os === "macOS") return "Mac";
    if (os === "Linux") return "Linux の PC";
    if (os === "Horizon OS") return "Meta Quest";
    if (os === "Playstation" || /playstation/i.test(os)) return "PlayStation";
    if (/xbox/i.test(os)) return "Xbox";
    return os || "不明な端末";
}

/** 使っているアプリ（Discord の client_info.platform） */
export function clientLabel(platform: string | undefined) {
    const p = platform ?? "";
    if (/^Discord iOS$/i.test(p)) return "Discord アプリ（iPhone・iPad）";
    if (/^Discord Android$/i.test(p)) return "Discord アプリ（Android）";
    if (/^Discord Client$/i.test(p)) return "Discord アプリ（PC）";
    if (/chrome|edge|firefox|safari|opera|brave|vivaldi/i.test(p)) return `${p}（ブラウザ）`;
    return p || "不明なアプリ";
}

function readTime(value: string | Date | undefined) {
    const t = value instanceof Date ? value : typeof value === "string" ? new Date(value) : null;
    return t && !Number.isNaN(t.getTime()) ? t : null;
}

/** 「2026年12月20日 8:54」 */
export function formatSessionDate(value: string | Date | undefined): string {
    const t = readTime(value);
    if (!t) return "";
    return `${t.getFullYear()}年${t.getMonth() + 1}月${t.getDate()}日 ${t.getHours()}:${String(t.getMinutes()).padStart(2, "0")}`;
}

/** 「たった今」「5 分前」「3 時間前」「2 日前」 */
export function relativeTime(value: string | Date | undefined, now = Date.now()): string {
    const t = readTime(value);
    if (!t) return "";
    const min = Math.floor((now - t.getTime()) / 60000);
    if (min < 1) return "たった今";
    if (min < 60) return `${min} 分前`;
    const hour = Math.floor(min / 60);
    if (hour < 24) return `${hour} 時間前`;
    const day = Math.floor(hour / 24);
    return day < 60 ? `${day} 日前` : `${Math.floor(day / 30)} か月前`;
}

/** いまの端末をいちばん上に、あとは最近使った順に並べる */
export function sortSessions(sessions: Session[], current?: string): Session[] {
    const time = (s: Session) => readTime(s.approx_last_used_time)?.getTime() ?? 0;
    return sessions.slice().sort((a, b) => {
        if (current) {
            if (a.id_hash === current) return -1;
            if (b.id_hash === current) return 1;
        }
        return time(b) - time(a);
    });
}

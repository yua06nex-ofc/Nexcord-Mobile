/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// React Native の URL は hostname などが未実装で例外になるため、ホスト名は自前で取り出す。

const HOST_RE = /^[a-z][a-z\d+.-]*:\/\/(?:[^@/?#\s]*@)?(\[[^\]/?#]*\]|[^:/?#\s]+)/i;

/** URL のホスト名を小文字で返す。取り出せなければ null */
export function hostOf(url: string): string | null {
    const match = HOST_RE.exec(url);
    if (!match) return null;
    let host = match[1].toLowerCase();
    try {
        host = decodeURIComponent(host);
    } catch {
        return null;
    }
    // ブラウザは全角ドットや句点もドットとして扱う
    host = host.replace(/[。．｡]/g, ".");
    return host || null;
}

/**
 * ブラウザが IPv4 として解釈するホストか。
 * 10 進の 1 つの数（2130706433）や 16 進（0x7f.1）なども含める。
 */
export function isIpHost(host: string) {
    if (host.startsWith("[") && host.endsWith("]")) return true;
    const parts = host.split(".");
    if (parts.length > 4) return false;
    return parts.every(part => /^(0x[\da-f]*|\d+)$/i.test(part));
}

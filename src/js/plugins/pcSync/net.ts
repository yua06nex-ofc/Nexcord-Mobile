/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * PC と同期：同じ Wi-Fi の中の PC を探して、暗号化した設定を受け取る。
 * 送るのは合言葉から作った名前（keyIdFor）だけで、合言葉と API キーは送らない。
 * 同じ Wi-Fi の中のアドレス（10.x・172.16〜31.x・192.168.x）にだけつなぐ。
 * Discord の iOS アプリには、もともと「ローカルネットワーク」の許可の文が入っているので、IPA を作り直さなくてよい。
 * IP アドレスへの通信は App Transport Security の対象外なので、http で届く。
 */

import { getNativeModule } from "../../native/modules";
import { PORT } from "./keys";

const PROBE_TIMEOUT_MS = 1200;
const FETCH_TIMEOUT_MS = 8000;
const BATCH = 32;

export function isPrivateV4(address: unknown): address is string {
    if (typeof address !== "string") return false;
    const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(address);
    if (!m) return false;
    const parts = m.slice(1).map(Number);
    if (parts.some(n => n > 255)) return false;
    const [a, b] = parts;
    return a === 10 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31);
}

/** 探す順番：前に見つけた PC、そのあと同じ /24 の中を、自分に近い番号から */
export function candidates(own: string | null, saved: string | null): string[] {
    const out: string[] = [];
    if (isPrivateV4(saved)) out.push(saved);
    if (!isPrivateV4(own)) return out;
    const parts = own.split(".");
    const prefix = parts.slice(0, 3).join(".") + ".";
    const self = Number(parts[3]);
    const order = Array.from({ length: 254 }, (_, i) => i + 1)
        .filter(n => n !== self)
        .sort((x, y) => Math.abs(x - self) - Math.abs(y - self));
    for (const n of order) {
        const host = prefix + n;
        if (host !== saved) out.push(host);
    }
    return out;
}

export function syncUrl(host: string, keyId: string, rev = false) {
    return `http://${host}:${PORT}/nexcord/phone-sync/v1/${keyId}${rev ? "/rev" : ""}`;
}

/** PC が iPhone 用に作ったログイン（3 分間・1 回だけ受け取れる） */
export function loginUrl(host: string, keyId: string) {
    return `http://${host}:${PORT}/nexcord/phone-sync/v1/${keyId}/login`;
}

/** 時間を区切った fetch。届かなければ null */
export async function getText(url: string, timeoutMs = FETCH_TIMEOUT_MS): Promise<{ status: number; body: string; } | null> {
    const Controller = (globalThis as { AbortController?: typeof AbortController; }).AbortController;
    const controller = Controller ? new Controller() : null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<null>(resolve => { timer = setTimeout(() => { controller?.abort(); resolve(null); }, timeoutMs); });
    try {
        const request = fetch(url, { method: "GET", headers: { Accept: "application/json" }, signal: controller?.signal } as never)
            .then(async (res: Response) => ({ status: res.status, body: res.status === 200 ? await res.text() : "" }))
            .catch(() => null);
        return await Promise.race([request, timeout]);
    } finally {
        clearTimeout(timer);
    }
}

/** この iPhone の Wi-Fi のアドレス（Discord に入っている NetInfo から）。分からなければ null */
export async function ownAddress(): Promise<string | null> {
    try {
        const netInfo = getNativeModule("RNCNetInfo")?.module as { getCurrentState?(iface?: string | null): Promise<any>; } | undefined;
        const state = await netInfo?.getCurrentState?.(null);
        const ip = state?.details?.ipAddress;
        return isPrivateV4(ip) ? ip : null;
    } catch {
        return null;
    }
}

async function probe(host: string, keyId: string): Promise<{ host: string; rev: string; } | null> {
    const res = await getText(syncUrl(host, keyId, true), PROBE_TIMEOUT_MS);
    if (!res || res.status !== 200) return null;
    try {
        const rev = JSON.parse(res.body)?.rev;
        return typeof rev === "string" && /^[0-9a-f]{8,64}$/.test(rev) ? { host, rev } : null;
    } catch {
        return null;
    }
}

/** 合言葉の設定を持っている PC を探す。見つかればアドレスと印 */
export async function findPc(keyId: string, hosts: string[]): Promise<{ host: string; rev: string; } | null> {
    for (let start = 0; start < hosts.length; start += BATCH) {
        const found = (await Promise.all(hosts.slice(start, start + BATCH).map(host => probe(host, keyId)))).find(Boolean);
        if (found) return found;
    }
    return null;
}

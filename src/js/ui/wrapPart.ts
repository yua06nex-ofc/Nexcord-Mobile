/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// Discord の部品（関数・クラス・memo・forwardRef）の描いたものを差し替える。
// 元の部品は必ず呼ぶ（呼ばないと、元の部品の中のフックの数が描くたびに変わり、React が落ちる）。
// 差し替えたものは別の部品（要素）として返すので、こちらのフックはその部品の中で数えられる。

import { instead } from "../api/patcher";
import { isObject } from "../lib/describe";

const REACT_MEMO = Symbol.for("react.memo");
const REACT_FORWARD_REF = Symbol.for("react.forward_ref");

/** 描いたものを受け取り、代わりに描くものを返す。args は元の部品に渡った値（props など） */
export type PartRender = (rendered: unknown, args: unknown[]) => unknown;

/**
 * holder[key] の部品を包む。包めたら、包んだ形の名前（「関数」「memo」など）を返す。包めなければ undefined。
 * フック（use で始まる名前）は包まない
 */
export function wrapPart(holder: Record<string, any>, key: string, render: PartRender, shape = ""): string | undefined {
    const value = holder[key];
    if (typeof value === "function") {
        if (/^use[A-Z]/.test(key) || /^use[A-Z]/.test(value.name ?? "")) return undefined;
        const proto = value.prototype;
        if (proto && typeof proto.render === "function") return wrapPart(proto, "render", render, `${shape}クラス`);
        try {
            instead(holder, key, (args, original) => {
                const out = original(...args);
                try {
                    return render(out, args);
                } catch {
                    return out;
                }
            });
        } catch {
            // 書き換えられない（凍った・getter だけの）書き出し
            return undefined;
        }
        return holder[key] !== value ? `${shape}関数` : undefined;
    }
    if (!isObject(value)) return undefined;
    if (value.$$typeof === REACT_MEMO) return wrapPart(value, "type", render, `${shape}memo・`);
    if (value.$$typeof === REACT_FORWARD_REF && typeof value.render === "function") return wrapPart(value, "render", render, `${shape}forwardRef・`);
    return undefined;
}

/** ファイルの書き出しのうち、default か、名前が test に合う部品を包む。包んだものの「名前（形）」を返す */
export function wrapExports(exports: unknown, test: RegExp, render: PartRender): string[] {
    if (!isObject(exports)) return [];
    const done: string[] = [];
    // default と名前付きの書き出しが同じ部品のことがある。2 回包むと差し替えが 2 回かかるので、2 つ目からは包んだものを入れる
    // （関数は書き出しの値ごと入れ替わる。memo・forwardRef は中身を包むので、同じものを指していればそのままでよい）
    const wrapped = new Map<unknown, string>();
    const keys = Object.keys(exports);
    for (const key of keys) {
        if (key !== "default" && !test.test(key)) continue;
        const value = exports[key];
        const first = wrapped.get(value);
        if (first !== undefined) {
            if (typeof value === "function") shareWrapped(exports, key, first);
            continue;
        }
        const shape = wrapPart(exports, key, render);
        if (!shape) continue;
        wrapped.set(value, key);
        done.push(`${key}（${shape}）`);
    }
    return done;
}

function shareWrapped(exports: Record<string, any>, key: string, from: string) {
    try {
        exports[key] = exports[from];
    } catch { }
}

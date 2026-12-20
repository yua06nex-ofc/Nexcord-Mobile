/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// Discord の入力欄（ChatInput）が画面に出ているかを知り、入力欄の中に Mirei のバーを入れる。
// 入力欄の部品を包み、描かれている間だけ数を 1 増やす（画面から外れたら戻す）。
// 入力欄のいちばん外の箱（View）の最後に、Mirei のバーの枠を足す。こうすると、バーは入力欄の文字の欄のすぐ下に
// つながって出て、キーボードを開いても入力欄といっしょに動く（Windows 版の、入力欄の下のバーと同じ置き方）。
// v0.0.34 の実機では、いちばん外が View でなかったため入力欄の上に浮かび、Discord の「手を振る」ボタンと重なった。
// そこで、いちばん外が Discord の部品（関数・memo・forwardRef）なら、その部品を代わりに描く小さな部品で包み、
// 中をたどって最初の箱を探す（3 段まで）。Fragment や Context の Provider は、その子をたどる。
// それでも箱が見つからない版では足さず、画面の上の層（ui.tsx の MireiLayer）が入力欄の上に浮かべて出す。
// 包むのは、部品が初期化されるとき（まだ一度も描かれていないとき）だけ。描かれたあとに包むと、
// React のフックの数が途中で変わって入力欄が壊れるため。同じ理由で、一度包んだら外さない。

import { after } from "../../api/patcher";
import { nameOf, onModuleInitialized, tracked } from "../../metro";
import { getBoundary } from "../../ui/overlay";
import { getReact, getReactNative, h } from "../../ui/react";

/** 入力欄の中に入れる部品（Mirei のバー）。ui.tsx から登録する（読み込みが輪にならないように） */
let Banner: (() => unknown) | undefined;
export function setChatBanner(component: (() => unknown) | undefined) {
    Banner = component;
    emit();
}

/** 入力欄の後ろに敷く部品（Liquid Glass 風のガラス）。ui/ChatGlass.tsx を ui.tsx から登録する */
let Backdrop: (() => unknown) | undefined;
export function setChatBackdrop(component: (() => unknown) | undefined) {
    Backdrop = component;
    emit();
}

/**
 * バーを画面のいちばん下に寄せる量。入力欄の箱は、下にホームバーの分の余白（paddingBottom）を持つので、
 * バーをその余白の中へ下げる。ホームバーの線と重ならないよう、下に BOTTOM_KEEP だけ残す。
 * キーボードを開いているときは、Discord が余白をなくすので、ここも 0 になる
 */
export const BOTTOM_KEEP = 6;
export function bannerDrop(paddingBottom: unknown) {
    const pad = typeof paddingBottom === "number" && Number.isFinite(paddingBottom) ? paddingBottom : 0;
    // キーボードを開いているときは、余白が小さい（ホームバーの分がない）ので下げない
    return pad < MIN_HOME_PAD ? 0 : Math.max(0, Math.round(pad - BOTTOM_KEEP));
}
/** これより小さい余白は、ホームバーの分ではない */
const MIN_HOME_PAD = 12;

/** 測って下げるときの上限（ホームバーの分より大きくは下げない） */
export const MAX_MEASURED_DROP = 30;
/**
 * 余白が分からない版で、バーの下から画面の下までの間（gap）から下げる量を決める。
 * v0.0.47 の実機では、バーの下に写真の見える 28 ほどの隙間が残っていた。キーボードが出ているときは下げない
 */
export function measuredDrop(gap: number, keyboardOpen: boolean) {
    if (keyboardOpen || !Number.isFinite(gap)) return 0;
    const drop = Math.round(gap - BOTTOM_KEEP);
    return drop > 0 && drop <= MAX_MEASURED_DROP ? drop : 0;
}

/** 入力欄の中に必ず置く枠。中身がなければ何も描かない（入力欄の形を変えないように、枠はいつも置く） */
function BannerSlot(props: { drop?: number; }) {
    const React = getReact();
    const { View } = getReactNative();
    const [, rerender] = React.useReducer((n: number) => n + 1, 0);
    React.useEffect(() => onChatInputChange(rerender), []);
    const measured = useMeasuredDrop(!(props.drop ?? 0));
    if (!Banner) return null;
    const inner = h(getBoundary(), null, h(Banner, null));
    if (!View) return inner;
    if (props.drop) return h(View, { style: { marginBottom: -props.drop } }, inner);
    // 測った分は、形を変えずに（transform で）見た目だけ下げる。v0.0.48 では marginBottom で下げたため、
    // 下げると測る箱も縮んで隙間が大きく測れ、さらに下げる…をくり返して、バーが画面の下に隠れた
    const drop = measured.drop;
    return h(View, { ref: measured.ref, onLayout: measured.measure, collapsable: false },
        h(View, { style: drop > 0 ? { transform: [{ translateY: drop }] } : undefined }, inner));
}

/** バーの枠の位置を測り、画面の下との隙間の分だけ下げる量を返す（enabled のときだけ） */
function useMeasuredDrop(enabled: boolean) {
    const React = getReact();
    const { Keyboard, Dimensions } = getReactNative() as any;
    const ref = React.useRef(null as any);
    const [drop, setDrop] = React.useState(0);
    const keyboard = React.useRef(false);
    const measure = () => {
        const node = ref.current;
        if (!enabled || !node || typeof node.measureInWindow !== "function") return;
        try {
            node.measureInWindow((_x: number, y: number, _w: number, height: number) => {
                const win = Dimensions?.get?.("window")?.height;
                if (typeof win !== "number" || !height) return;
                const next = measuredDrop(win - (y + height), keyboard.current || !!Keyboard?.isVisible?.());
                chatInputState.measuredGap = Math.round(win - (y + height));
                setDrop((old: number) => old === next ? old : next);
            });
        } catch { }
    };
    React.useEffect(() => {
        if (!enabled || !Keyboard?.addListener) return;
        const subs = [
            Keyboard.addListener("keyboardWillShow", () => { keyboard.current = true; setDrop(0); }),
            Keyboard.addListener("keyboardDidHide", () => { keyboard.current = false; setTimeout(measure, 50); })
        ];
        return () => { for (const sub of subs) { try { sub?.remove?.(); } catch { } } };
    }, [enabled]);
    return { ref, drop: enabled ? drop : 0, measure };
}

function paddingBottomOf(style: unknown): unknown {
    if (Array.isArray(style)) {
        let found: unknown;
        for (const item of style) {
            const value = paddingBottomOf(item);
            if (value !== undefined) found = value;
        }
        return found;
    }
    if (!style || typeof style !== "object") return undefined;
    const s = style as Record<string, unknown>;
    return s.paddingBottom ?? s.paddingVertical ?? s.padding;
}

/** 入力欄の箱の後ろに敷く枠（中身は zIndex -1 で、入力欄とバーの後ろに回る） */
function BackdropSlot() {
    const React = getReact();
    const [, rerender] = React.useReducer((n: number) => n + 1, 0);
    React.useEffect(() => onChatInputChange(rerender), []);
    return Backdrop ? h(getBoundary(), null, h(Backdrop, null)) : null;
}

/** ネイティブの箱のうち、中に足してよいもの（文字の欄・画像・スクロールなどの中には入れない） */
const HOST_BOX = /^(RCTView|RCTSafeAreaView|RNCSafeAreaView)$/;
/** 子を自分の箱の中に並べるクラスの部品（React Native の KeyboardAvoidingView など） */
const CLASS_BOX = /^(KeyboardAvoidingView|SafeAreaView)$/;
/** たどる深さ（入力欄の部品の中の、Discord の部品の段数） */
const MAX_DEPTH = 3;

const FRAGMENT = Symbol.for("react.fragment");
const MEMO = Symbol.for("react.memo");
const FORWARD_REF = Symbol.for("react.forward_ref");
const CONTEXT = Symbol.for("react.context");
const PROVIDER = Symbol.for("react.provider");

/** 入力欄のいちばん外が、中に足してよい箱（View・Animated.View・ネイティブの箱）か */
function isBox(type: unknown) {
    if (typeof type === "string") return HOST_BOX.test(type);
    const RN = getReactNative() as { View?: unknown; Animated?: { View?: unknown; }; };
    if (type != null && (type === RN.View || type === RN.Animated?.View)) return true;
    const name = nameOf(type);
    return name === "View" || name === "AnimatedComponent(View)" || name === "Animated(View)";
}

function isElement(value: any): value is { type: any; key: any; props: any; } {
    return !!value && typeof value === "object" && "props" in value && "type" in value && !Array.isArray(value);
}

function labelOf(type: any): string {
    if (typeof type === "string") return type;
    if (type === FRAGMENT) return "Fragment";
    return nameOf(type) ?? (typeof type === "function" ? "無名" : String(type?.$$typeof?.description ?? typeof type));
}

/** 箱の最後にバーの枠とガラスの枠を足す（元の中身はそのまま 1 つ目に置くので、入力欄の部品は作り直されない） */
function appendSlot(element: any, path: string[]) {
    const React = getReact();
    chatInputState.path = path.join(" › ");
    const pad = paddingBottomOf(element.props.style);
    chatInputState.bottomPad = typeof pad === "number" ? pad : -1;
    setPlacement("inside");
    return React.cloneElement!(element, undefined, element.props.children, h(BannerSlot, { key: "nexcord-mirei-bar", drop: bannerDrop(pad) }), h(BackdropSlot, { key: "nexcord-glass" }));
}

let emitTimer: ReturnType<typeof setTimeout> | undefined;

/** バーの場所を記録する。知らせは描き終わってから出す（描いている途中にほかの部品を描き直させない） */
function setPlacement(placement: "inside" | "outside") {
    if (chatInputState.placement === placement) return;
    chatInputState.placement = placement;
    if (emitTimer) return;
    emitTimer = setTimeout(() => {
        emitTimer = undefined;
        emit();
    }, 0);
}

/** 部品を代わりに描く小さな部品（種類ごとに 1 つ。描くたびに同じものを使うので、作り直しは起きない） */
const hosts = new Map<unknown, unknown>();

function hostFor(type: any, depth: number, path: string[]): unknown {
    const key = type;
    if (hosts.has(key)) return hosts.get(key);
    const React = getReact() as any;
    let host: any;
    const label = labelOf(type);
    const next = (out: unknown) => {
        if (out == null) return out;
        const placed = place(out, depth + 1, [...path, label]);
        if (!placed) setPlacement("outside");
        return placed ?? out;
    };
    if (typeof type === "function" && !type.prototype?.isReactComponent && !type.contextTypes) {
        host = function NexcordInputHost(props: any) { return next(type(props)); };
    } else if (type?.$$typeof === FORWARD_REF && typeof type.render === "function") {
        host = function NexcordInputHost(props: any) {
            const { ref, ...rest } = props ?? {};
            return next(type.render(rest, ref ?? null));
        };
    } else if (type?.$$typeof === MEMO && type.type != null && typeof React.memo === "function") {
        const inner = hostFor(type.type, depth, path);
        host = inner ? React.memo(inner, type.compare ?? undefined) : undefined;
    }
    if (host && typeof host === "function") host.displayName = `Nexcord(${label})`;
    hosts.set(key, host);
    return host;
}

/** いちばん外から、バーの枠を足せる箱を探して足す。足せなければ undefined */
function place(element: any, depth: number, path: string[]): any {
    if (!isElement(element)) return undefined;
    const React = getReact() as any;
    const type = element.type;
    const label = labelOf(type);
    // 診断用：どこまでたどったか（足せたときは足した箱まで）
    chatInputState.path = [...path, label].join(" › ");
    if (isBox(type)) return appendSlot(element, [...path, label]);
    // Fragment・Provider は、その子の中から探す（子が 1 つのときだけ。並んでいるときは並びを変えない）
    if (type === FRAGMENT || type?.$$typeof === CONTEXT || type?.$$typeof === PROVIDER) {
        const child = element.props?.children;
        if (!isElement(child)) return undefined;
        const placed = place(child, depth, [...path, label]);
        return placed ? React.cloneElement(element, undefined, placed) : undefined;
    }
    // 子を自分の箱の中に並べるクラスの部品は、子の最後に足す
    if (typeof type === "function" && type.prototype?.isReactComponent) {
        if (!CLASS_BOX.test(nameOf(type) ?? "")) return undefined;
        return appendSlot(element, [...path, label]);
    }
    if (depth >= MAX_DEPTH) return undefined;
    const host = hostFor(type, depth, path);
    if (!host) return undefined;
    return React.createElement(host, element.key != null ? { ...element.props, key: element.key } : element.props);
}

/** 入力欄の描いた結果の中の箱の最後に、バーの枠を足す。足せなければ undefined */
export function withBanner(result: any) {
    const React = getReact();
    if (typeof React.cloneElement !== "function" || typeof React.createElement !== "function") return undefined;
    return place(result, 0, []);
}

const CHAT_INPUT_PATH = /(^|\/)chat_input\/native\/ChatInput\.tsx$/;
const PROBE_PATH = /chat_input/i;

export const chatInputState = {
    /** 包んだ入力欄の部品 */
    wrapped: [] as string[],
    /** バーを入力欄の中に入れられたか（inside：中に入れた / outside：入れられないので上に浮かべる / 空：まだ描かれていない） */
    placement: "" as "" | "inside" | "outside",
    /** 診断用：入力欄のいちばん外の部品の名前 */
    rootType: "",
    /** 診断用：バーを足した箱までのたどり方 */
    path: "",
    /** 診断用：バーを足した箱の下の余白（-1 は分からない）。バーはこの余白の中へ下げる */
    bottomPad: -1,
    /** 診断用：バーの下から画面の下までの隙間（測ったとき。-1 は測っていない） */
    measuredGap: -1,
    /** いま画面に出ている入力欄の数 */
    mounted: 0,
    /** 診断用：入力欄まわりのファイル */
    seen: [] as string[]
};

const listeners = new Set<() => void>();
export function onChatInputChange(listener: () => void) {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
}
function emit() {
    for (const listener of listeners) {
        try { listener(); } catch { }
    }
}

/** 描いている間に呼ばれる。画面に出たら数を増やし、外れたら戻す */
function useMountCount() {
    try {
        getReact().useEffect(() => {
            chatInputState.mounted++;
            emit();
            return () => {
                chatInputState.mounted = Math.max(0, chatInputState.mounted - 1);
                emit();
            };
        }, []);
    } catch { }
}

function wrap(exports: any, label: string) {
    if (!exports || chatInputState.wrapped.includes(label)) return;
    const target = typeof exports.default === "function" ? [exports, "default"]
        : typeof exports.default?.type === "function" ? [exports.default, "type"]
        : typeof exports.default?.render === "function" ? [exports.default, "render"]
        : undefined;
    if (!target) return;
    const fn = target[0][target[1]];
    // クラスの部品は包まない（new で呼ばれるので）
    if (fn.prototype?.isReactComponent) return;
    try {
        after(target[0], target[1], (_args, result) => {
            useMountCount();
            if (result == null) return undefined;
            try {
                chatInputState.rootType = labelOf((result as any)?.type);
                // いちばん外が箱なら、ここで足す。Discord の部品なら包んだ部品が描かれるときに足す（場所はそこで記録する）
                const placed = withBanner(result);
                if (!placed) setPlacement("outside");
                return placed;
            } catch {
                setPlacement("outside");
                return undefined;
            }
        });
        chatInputState.wrapped.push(label);
    } catch { }
}

function inspect(filePath: string | undefined, exports: any) {
    if (filePath && PROBE_PATH.test(filePath) && chatInputState.seen.length < 30) chatInputState.seen.push(filePath);
    if (filePath && CHAT_INPUT_PATH.test(filePath)) wrap(exports, filePath);
    else if (nameOf(exports?.default) === "ChatInput" || nameOf(exports?.default?.type) === "ChatInput") wrap(exports, filePath ?? "ChatInput");
}

let watching = false;

/** 入力欄の部品を見張る（1 回だけ）。すでに初期化された部品は、記録だけして包まない */
export function watchChatInput() {
    if (watching) return;
    watching = true;
    for (const mod of tracked.values()) {
        if (mod.isInitialized && mod.filePath && PROBE_PATH.test(mod.filePath) && chatInputState.seen.length < 30) {
            chatInputState.seen.push(`${mod.filePath}（起動の途中で有効にしたので包まない）`);
        }
    }
    onModuleInitialized(mod => {
        try { inspect(mod.filePath, mod.publicModule?.exports); } catch { }
    });
}

/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// Nexcord の画面は、Discord に入っている React と React Native の部品で描く。
// 別の React を持ち込むとフックが動かないので、必ず Discord のものを Metro から探して使う。

import { byProps, find, nameOf } from "../metro";

export interface ReactLike {
    createElement(type: unknown, props?: unknown, ...children: unknown[]): unknown;
    useState<T>(initial: T | (() => T)): [T, (value: T | ((prev: T) => T)) => void];
    useEffect(effect: () => void | (() => void), deps?: unknown[]): void;
    useReducer(reducer: (state: number, action: unknown) => number, initial: number): [number, (action?: unknown) => void];
    useRef<T>(initial: T): { current: T; };
    Fragment: unknown;
    /** 部品の中身を差し替えた写しを作る（Discord の React にはあるが、試験のにせものにはないこともある） */
    cloneElement?(element: unknown, props?: unknown, ...children: unknown[]): unknown;
}

let react: ReactLike | undefined;

export function getReact(): ReactLike {
    if (react) return react;
    const found = find(byProps("createElement", "useState", "useEffect", "Fragment"));
    if (!found) throw new Error("Discord の React が見つかりません");
    return react = found as ReactLike;
}

/** JSX の変換先（tsconfig の jsxFactory） */
export function h(type: unknown, props: unknown, ...children: unknown[]) {
    return getReact().createElement(type, props, ...children);
}

/** React の Fragment は Symbol.for("react.fragment") */
export const Fragment = Symbol.for("react.fragment");

const RN_PARTS = ["View", "Text", "ScrollView", "Switch", "Pressable", "Modal", "StyleSheet", "Linking", "TextInput", "Image", "ActivityIndicator", "Animated", "Easing", "Keyboard", "KeyboardAvoidingView", "Dimensions", "PanResponder"] as const;
type RNPart = typeof RN_PARTS[number];
/** なくても Nexcord の画面は出せる部品 */
const OPTIONAL_PARTS: readonly RNPart[] = ["Linking", "TextInput", "Image", "ActivityIndicator", "Animated", "Easing", "Keyboard", "KeyboardAvoidingView", "Dimensions", "PanResponder"];
export type ReactNativeLike = Record<RNPart, any>;

let rn: ReactNativeLike | undefined;

/** React Native の部品（react-native の index）。なければ部品ごとに探す */
export function getReactNative(): ReactNativeLike {
    if (rn) return rn;
    const index = find(byProps("View", "Text", "ScrollView", "Modal", "StyleSheet"));
    if (index) return rn = index as ReactNativeLike;

    const parts = {} as ReactNativeLike;
    for (const part of RN_PARTS) {
        parts[part] = part === "StyleSheet" ? find(byProps("create", "flatten", "hairlineWidth"))
            : part === "Linking" ? find(byProps("openURL", "canOpenURL"))
            : find(m => nameOf(m) === part);
    }
    const missing = RN_PARTS.filter(p => !parts[p] && !OPTIONAL_PARTS.includes(p));
    if (missing.length) throw new Error(`React Native の部品が見つかりません: ${missing.join(", ")}`);
    return rn = parts;
}

/** テスト用 */
export function setUIForTesting(r: ReactLike | undefined, n: ReactNativeLike | undefined) {
    react = r;
    rn = n;
}

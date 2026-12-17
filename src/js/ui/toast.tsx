/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// アプリの中に出す通知（画面の上から降りてくる帯）。Windows 版の showNotification の代わり。
// iPhone の通知（プッシュ通知）は Discord のサーバーから届くので、JS からは足せない。
// そのため、Discord を開いている間だけ、この帯で知らせる。

import { COLORS } from "./panelColors";
import { getReact, getReactNative, h } from "./react";

export interface Toast { title: string; body?: string; icon?: string; onPress?: () => void; }

const queue: (Toast & { id: number; })[] = [];
let nextId = 1;
const listeners = new Set<() => void>();
function emit() {
    for (const l of listeners) {
        try { l(); } catch { }
    }
}

/** 帯を出す。続けて来たら順に出す（たまりすぎたら古いものを捨てる） */
export function showToast(toast: Toast) {
    queue.push({ ...toast, id: nextId++ });
    if (queue.length > 5) queue.splice(0, queue.length - 5);
    emit();
}

function dismiss(id: number) {
    const index = queue.findIndex(t => t.id === id);
    if (index >= 0) queue.splice(index, 1);
    emit();
}

const SHOW_MS = 5000;

export function ToastHost() {
    const React = getReact();
    const { View, Text, Pressable, Image, Animated } = getReactNative();
    const [, rerender] = React.useReducer((n: number) => n + 1, 0);
    React.useEffect(() => {
        listeners.add(rerender);
        return () => { listeners.delete(rerender); };
    }, []);
    const current = queue[0];
    const slide = React.useRef(Animated ? new Animated.Value(-140) : null).current;

    React.useEffect(() => {
        if (!current || !slide) return;
        slide.setValue(-140);
        Animated.spring(slide, { toValue: 0, damping: 16, stiffness: 180, useNativeDriver: true }).start();
        const timer = setTimeout(() => hide(current.id), SHOW_MS);
        return () => clearTimeout(timer);
    }, [current?.id]);

    const hide = (id: number) => {
        if (!slide) return dismiss(id);
        Animated.timing(slide, { toValue: -140, duration: 220, useNativeDriver: true }).start(() => dismiss(id));
    };
    if (!current || !slide) return null;

    return (
        <View pointerEvents="box-none" style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }}>
            {h(Animated.View, { style: { position: "absolute", top: 52, left: 10, right: 10, transform: [{ translateY: slide }] } },
                h(Pressable, {
                    onPress: () => { hide(current.id); try { current.onPress?.(); } catch { } },
                    accessibilityRole: "button",
                    accessibilityLabel: current.title
                }, <View style={{
                    flexDirection: "row", alignItems: "center", padding: 12, borderRadius: 16,
                    backgroundColor: COLORS.card, borderWidth: 1, borderColor: COLORS.border,
                    shadowColor: "#000", shadowOpacity: 0.35, shadowRadius: 14, shadowOffset: { width: 0, height: 6 }
                }}>
                    {current.icon && Image ? h(Image, { source: { uri: current.icon }, style: { width: 36, height: 36, borderRadius: 18, marginRight: 10 } }) : null}
                    <View style={{ flex: 1 }}>
                        <Text numberOfLines={1} style={{ color: COLORS.text, fontSize: 15, fontWeight: "700" }}>{current.title}</Text>
                        {current.body ? <Text numberOfLines={2} style={{ color: COLORS.muted, fontSize: 13, marginTop: 2 }}>{current.body}</Text> : null}
                    </View>
                    {h(Pressable, { onPress: () => hide(current.id), hitSlop: 10 }, <Text style={{ color: COLORS.muted, fontSize: 18, marginLeft: 8 }}>×</Text>)}
                </View>))}
        </View>
    );
}

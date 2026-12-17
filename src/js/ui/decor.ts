/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// ずっと続く飾りの動き（Animated.loop）を、節電の決まり（../power の decorBudget）に合わせて動かす。
// ずっと動く飾りがあると、iPhone は画面を書き換え続けるので、電池を使う。
// 節電中は出てから数秒だけ動かし、止めたら元の位置へそっと戻す。

import { decorBudget, onPowerChange } from "../power";
import { getReact } from "./react";

interface LoopLike { start(): void; stop(): void; }

export function useDecorLoop(create: () => LoopLike | null, deps: unknown[], options: { settle?: () => void; always?: boolean; } = {}) {
    const React = getReact();
    const [, rerender] = React.useReducer((n: number) => n + 1, 0);
    React.useEffect(() => onPowerChange(rerender), []);
    const budget = options.always ? null : decorBudget();
    React.useEffect(() => {
        if (budget === 0) {
            options.settle?.();
            return;
        }
        const loop = create();
        if (!loop) return;
        loop.start();
        const timer = budget ? setTimeout(() => {
            loop.stop();
            options.settle?.();
        }, budget) : undefined;
        return () => {
            if (timer) clearTimeout(timer);
            loop.stop();
        };
    }, [...deps, budget]);
}

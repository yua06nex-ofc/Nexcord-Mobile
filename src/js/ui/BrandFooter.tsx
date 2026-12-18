/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// 設定画面のいちばん下に出す、Axiethic と NEX のロゴと著作権表記。
// ロゴの画像は、アイコンの見本と同じく、この版のタグの assets/brand から読む。
// 読めないとき（オフラインなど）は、ロゴを出さずに文字だけにする。

import { COLORS, tones } from "./panelColors";
import { getReact, getReactNative, h } from "./react";

declare const NEXCORD_VERSION: string;

/** 暗い地に置く版のロゴ（assets/brand）。width・height は画像そのものの大きさ、show は画面での高さ */
export const BRAND_LOGOS = [
    { id: "axiethic", label: "Axiethic", file: "axiethic-logo-on-dark.png", width: 369, height: 64, show: 20 },
    { id: "nex", label: "NEX", file: "nex-logo-on-dark.png", width: 513, height: 120, show: 16 }
] as const;

export const COPYRIGHT = "© 2026 Axiethic Ltd NEX";
export const COMPANY_LINE = "Axiethic Ltd（イギリス）・デベロッパーチーム NEX";

/** ロゴの画像の場所（リリースのタグの assets/brand） */
export function brandLogoUri(file: string, version = typeof NEXCORD_VERSION === "string" ? NEXCORD_VERSION : "") {
    return `https://raw.githubusercontent.com/yua06nex-ofc/Nexcord-Mobile/${version ? "v" + version : "main"}/assets/brand/${file}`;
}

export function BrandFooter() {
    const React = getReact();
    const { View, Text, Image } = getReactNative();
    const [failed, setFailed] = React.useState<string[]>([]);
    const t = tones();
    const logos = Image ? BRAND_LOGOS.filter(logo => !failed.includes(logo.id)) : [];

    const row: unknown[] = [];
    logos.forEach((logo, i) => {
        if (i > 0) row.push(<View key={`line-${logo.id}`} style={{ width: 1, height: 16, backgroundColor: t.separator, marginHorizontal: 14 }} />);
        row.push(h(Image, {
            key: logo.id,
            source: { uri: brandLogoUri(logo.file) },
            accessibilityLabel: logo.label,
            resizeMode: "contain",
            onError: () => setFailed(prev => prev.includes(logo.id) ? prev : [...prev, logo.id]),
            style: { width: Math.round(logo.show * logo.width / logo.height), height: logo.show, opacity: 0.92 }
        }));
    });

    return (
        <View style={{ alignItems: "center", paddingTop: 6, paddingBottom: 20 }}>
            {row.length ? <View style={{ flexDirection: "row", alignItems: "center", marginBottom: 12 }}>{row}</View> : null}
            <Text style={{ color: COLORS.muted, fontSize: 12, fontWeight: "600" }}>{COPYRIGHT}</Text>
            <Text style={{ color: t.faint, fontSize: 11, marginTop: 3 }}>{COMPANY_LINE}</Text>
        </View>
    );
}

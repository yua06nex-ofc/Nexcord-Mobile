/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// アイコンの PNG の予備（src/js/ui/iconImages.ts）を作る。Windows でだけ動く（WPF で描くため）。
//   npx tsx scripts/icons/build.mts
// v0.0.34 の実機で、Discord の react-native-svg がまだ読み込まれていないときに Mirei のバーのアイコンが空白になった。
// SVG が使えないときは、この白い PNG を Image の tintColor で色付けして出す。

import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { ICON_IMAGE_ITEMS, ICON_IMAGE_SIZE, iconSourceHash } from "./items";

const root = fileURLToPath(new URL("../../", import.meta.url));
const work = mkdtempSync(join(tmpdir(), "nexcord-icons-"));
try {
    const input = join(work, "in.json");
    const output = join(work, "out.json");
    writeFileSync(input, JSON.stringify(ICON_IMAGE_ITEMS));
    const log = execFileSync("powershell", [
        "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", join(root, "scripts/icons/renderIcons.ps1"),
        "-InputPath", input, "-OutputPath", output, "-Size", String(ICON_IMAGE_SIZE)
    ], { encoding: "utf8" });
    process.stdout.write(log);
    const images = JSON.parse(readFileSync(output, "utf8")) as Record<string, string>;
    const lines = Object.keys(images).sort().map(key => `    ${JSON.stringify(key)}: ${JSON.stringify(images[key])}`);
    const text = `/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// 自動で作ったファイル（scripts/icons/build.mts）。手で直さない。
// react-native-svg が見つからないときに使う、アイコンの白い PNG（${ICON_IMAGE_SIZE} px）。色は Image の tintColor で付ける。
// 名前：ふだんは「名前」、太い線は「名前@bold」、塗り（選んでいるとき）は「名前@active」。

/** 作ったときのアイコンの定義の指紋（定義を変えたら作り直す。tests/iconImages.test.ts が確かめる） */
export const ICON_SOURCE_HASH = ${JSON.stringify(iconSourceHash())};

export const ICON_IMAGES: Readonly<Record<string, string>> = {
${lines.join(",\n")}
};
`;
    writeFileSync(join(root, "src/js/ui/iconImages.ts"), text);
    console.log(`src/js/ui/iconImages.ts に ${lines.length} 枚を書きました（${Math.round(text.length / 1024)} KB）`);
} finally {
    rmSync(work, { recursive: true, force: true });
}

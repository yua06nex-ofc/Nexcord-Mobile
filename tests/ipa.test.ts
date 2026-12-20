/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { unzipSync, zipSync } from "fflate";

import { buildIpa, DYLIB_LOAD_PATH, inspectIpa, readPlist, writePlist } from "../scripts/ipa/ipa";
import { inspectMachO, insertDylib } from "../scripts/ipa/macho";

/** 最小の arm64 Mach-O：__TEXT（セクション 1 つ）、LC_LOAD_DYLIB 1 つ、必要なら LC_ENCRYPTION_INFO_64 */
function fakeMachO({ encrypted = false, textOffset = 0x4000 } = {}) {
    const buf = Buffer.alloc(0x8000);
    const cmds: Buffer[] = [];

    const seg = Buffer.alloc(72 + 80);
    seg.writeUInt32LE(0x19, 0); seg.writeUInt32LE(seg.length, 4); seg.write("__TEXT", 8);
    seg.writeBigUInt64LE(0n, 40); seg.writeBigUInt64LE(0x8000n, 48); seg.writeUInt32LE(1, 64);
    seg.write("__text", 72); seg.write("__TEXT", 88); seg.writeBigUInt64LE(0x100n, 72 + 40); seg.writeUInt32LE(textOffset, 72 + 48);
    cmds.push(seg);

    const name = Buffer.from("/usr/lib/libSystem.B.dylib\0");
    const dylib = Buffer.alloc(Math.ceil((24 + name.length) / 8) * 8);
    dylib.writeUInt32LE(0xc, 0); dylib.writeUInt32LE(dylib.length, 4); dylib.writeUInt32LE(24, 8); name.copy(dylib, 24);
    cmds.push(dylib);

    if (encrypted) {
        const enc = Buffer.alloc(24);
        enc.writeUInt32LE(0x2c, 0); enc.writeUInt32LE(24, 4); enc.writeUInt32LE(1, 16);
        cmds.push(enc);
    }

    const all = Buffer.concat(cmds);
    buf.writeUInt32LE(0xfeedfacf, 0);
    buf.writeUInt32LE(0x0100000c, 4); // CPU_TYPE_ARM64
    buf.writeUInt32LE(2, 12); // MH_EXECUTE
    buf.writeUInt32LE(cmds.length, 16);
    buf.writeUInt32LE(all.length, 20);
    all.copy(buf, 32);
    return buf;
}

function fakeIpa(binary: Buffer, extra: Record<string, Uint8Array> = {}) {
    const info = { CFBundleIdentifier: "com.hammerandchisel.discord", CFBundleExecutable: "Discord", CFBundleShortVersionString: "300.0", CFBundleVersion: "1", CFBundleIconName: "AppIcon", UISupportedDevices: ["iPhone13,1"] };
    return zipSync({
        "Payload/Discord.app/Info.plist": writePlist(info),
        "Payload/Discord.app/Discord": binary,
        "Payload/Discord.app/PlugIns/Share.appex/Share": new Uint8Array([1]),
        "Payload/Discord.app/_CodeSignature/CodeResources": new Uint8Array([1]),
        ...extra
    });
}

test("LC_LOAD_DYLIB を足し、2 回目は何もしない", () => {
    const once = insertDylib(fakeMachO(), DYLIB_LOAD_PATH);
    const [slice] = inspectMachO(once);
    assert.deepEqual(slice.dylibs, ["/usr/lib/libSystem.B.dylib", DYLIB_LOAD_PATH]);
    assert.equal(once.readUInt32LE(16), 3);
    const twice = insertDylib(once, DYLIB_LOAD_PATH);
    assert.equal(twice.readUInt32LE(16), 3);
});

test("暗号化されたままの実行ファイルと、空きがないものは断る", () => {
    assert.throws(() => insertDylib(fakeMachO({ encrypted: true }), DYLIB_LOAD_PATH), /暗号化/);
    assert.throws(() => insertDylib(fakeMachO({ textOffset: 32 + 152 + 48 }), DYLIB_LOAD_PATH), /空き/);
});

test("IPA の確認で、余計な読み込みと暗号化を見つける", () => {
    const clean = inspectIpa(fakeIpa(fakeMachO()));
    assert.equal(clean.encrypted, false);
    assert.deepEqual(clean.suspiciousDylibs, []);
    assert.deepEqual(clean.extensions, ["PlugIns/Share.appex"]);

    const injected = inspectIpa(fakeIpa(insertDylib(fakeMachO(), "@executable_path/Frameworks/Stealer.dylib")));
    assert.deepEqual(injected.suspiciousDylibs, ["@executable_path/Frameworks/Stealer.dylib"]);

    assert.equal(inspectIpa(fakeIpa(fakeMachO({ encrypted: true }))).encrypted, true);
});

test("組み立てた IPA の中身", () => {
    const out = unzipSync(buildIpa(fakeIpa(fakeMachO()), {
        dylib: new Uint8Array([0xde, 0xad]),
        resources: { "nexcord.js": new TextEncoder().encode("1"), "Info.plist": new Uint8Array([1]) },
        icon: new Uint8Array([0x89])
    }));
    const app = "Payload/Discord.app/";
    assert.deepEqual([...out[app + "Frameworks/NexcordTweak.dylib"]], [0xde, 0xad]);
    assert.ok(out[app + "NexcordResources.bundle/nexcord.js"]);
    assert.ok(!Object.keys(out).some(name => name.includes("PlugIns/")));
    assert.ok(!Object.keys(out).some(name => name.includes("_CodeSignature/")));
    assert.ok(inspectMachO(Buffer.from(out[app + "Discord"]))[0].dylibs.includes(DYLIB_LOAD_PATH));

    const info = readPlist(out[app + "Info.plist"]);
    assert.equal(info.CFBundleDisplayName, "Nexcord");
    assert.equal(info.UISupportedDevices, undefined);
    assert.equal(info.CFBundleIconName, undefined);
    assert.ok(out[app + "NexcordIcon60x60@3x.png"]);
});

test("Nexcord のアイコンを切り替えアイコンとして足し、Discord のものも残す", () => {
    const png = (n: number) => new Uint8Array([n]);
    const ipa = fakeIpa(fakeMachO());
    const files = unzipSync(ipa);
    const app = "Payload/Discord.app/";
    const info = readPlist(files[app + "Info.plist"]);
    info.CFBundleIcons = { CFBundlePrimaryIcon: { CFBundleIconName: "AppIcon" }, CFBundleAlternateIcons: { Rainbow: { CFBundleIconName: "Rainbow" } } };
    files[app + "Info.plist"] = new Uint8Array(writePlist(info));
    const out = unzipSync(buildIpa(zipSync(files), {
        dylib: new Uint8Array([1]),
        resources: { "nexcord.js": new Uint8Array([1]) },
        icon: png(9),
        alternateIcons: { Sakura: { 120: png(1), 152: png(2), 180: png(3) } }
    }));
    assert.deepEqual([...out[app + "NexcordAlt-Sakura@2x.png"]], [1]);
    assert.deepEqual([...out[app + "NexcordAlt-Sakura@2x~ipad.png"]], [2]);
    assert.deepEqual([...out[app + "NexcordAlt-Sakura@3x.png"]], [3]);
    const icons = readPlist(out[app + "Info.plist"]).CFBundleIcons as any;
    assert.deepEqual(icons.CFBundlePrimaryIcon, { CFBundleIconFiles: ["NexcordIcon60x60"] });
    assert.deepEqual(icons.CFBundleAlternateIcons.Rainbow, { CFBundleIconName: "Rainbow" });
    assert.deepEqual(icons.CFBundleAlternateIcons["NexcordAlt-Sakura"], { CFBundleIconFiles: ["NexcordAlt-Sakura"], UIPrerenderedIcon: false });
});

test("起動画面：組み立てた起動画面と画像の両方があるときだけ、アプリに置く", async () => {
    const { installLaunchScreen, LAUNCH_NAME } = await import("../scripts/ipa/ipa");
    const bytes = (text: string) => new TextEncoder().encode(text);
    const app = "Payload/Discord.app/";
    const resources = {
        [`launch/${LAUNCH_NAME}.png`]: bytes("png"),
        [`launch/${LAUNCH_NAME}.storyboardc/Info.plist`]: bytes("plist"),
        [`launch/${LAUNCH_NAME}.storyboardc/01J-lp-oVM-view-Ze5-6b-2t3.nib`]: bytes("nib")
    };
    const files: Record<string, Uint8Array> = { [`${app}${LAUNCH_NAME}.storyboardc/old.nib`]: bytes("old") };
    assert.equal(installLaunchScreen(files, app, resources), true);
    assert.ok(files[`${app}${LAUNCH_NAME}.png`]);
    assert.ok(files[`${app}${LAUNCH_NAME}.storyboardc/Info.plist`]);
    assert.ok(files[`${app}${LAUNCH_NAME}.storyboardc/01J-lp-oVM-view-Ze5-6b-2t3.nib`]);
    assert.equal(files[`${app}${LAUNCH_NAME}.storyboardc/old.nib`], undefined);

    const onlyImage = { [`launch/${LAUNCH_NAME}.png`]: bytes("png") };
    const untouched: Record<string, Uint8Array> = {};
    assert.equal(installLaunchScreen(untouched, app, onlyImage), false);
    assert.deepEqual(Object.keys(untouched), []);
});

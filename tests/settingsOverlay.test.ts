/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { before } from "../src/js/api/patcher";
import { getSettings, resetSettingsForTesting, SETTINGS_KEY, settingsStorage, updateSettings } from "../src/js/api/settings";
import { registerBridge } from "../src/js/native/bridge";
import { closeSettings, openSettings, overlayState, patchAppRegistry } from "../src/js/ui/overlay";
import { setUIForTesting } from "../src/js/ui/react";

const g = globalThis as Record<string, any>;

test("settings: SettingsManager に JSON で保存し、次の起動で読み戻す", () => {
    const store: Record<string, unknown> = { [SETTINGS_KEY]: JSON.stringify({ plugins: { A: { enabled: true } } }) };
    g.nativeModuleProxy = {
        SettingsManager: {
            getConstants: () => ({ settings: { ...store } }),
            setValues: (v: Record<string, unknown>) => Object.assign(store, v)
        }
    };
    resetSettingsForTesting();
    assert.equal(settingsStorage(), "SettingsManager");
    assert.equal(getSettings().plugins.A.enabled, true);
    assert.equal(getSettings().showDiagnosticsOnUpdate, true);

    updateSettings(s => { s.showDiagnosticsOnUpdate = false; s.plugins.B = { enabled: false }; });
    const saved = JSON.parse(store[SETTINGS_KEY] as string);
    assert.equal(saved.showDiagnosticsOnUpdate, false);
    assert.equal(saved.plugins.B.enabled, false);
    assert.equal(saved.plugins.A.enabled, true);

    // 壊れた JSON は初期値に戻す
    store[SETTINGS_KEY] = "{broken";
    resetSettingsForTesting();
    assert.equal(getSettings().showDiagnosticsOnUpdate, true);
    delete g.nativeModuleProxy;
    resetSettingsForTesting();
});

test("overlay: registerComponent に渡したルートを Nexcord の画面ごと包む", () => {
    const created: any[] = [];
    const fakeReact: any = {
        createElement: (type: unknown, props: unknown, ...children: unknown[]) => { const el = { type, props, children }; created.push(el); return el; },
        useState: (v: unknown) => [v, () => { }],
        useEffect: () => { },
        useReducer: () => [0, () => { }],
        Fragment: Symbol.for("react.fragment"),
        Component: class { props: any; constructor(p: any) { this.props = p; } }
    };
    setUIForTesting(fakeReact, { Modal: "Modal" } as any);

    const registered: Record<string, () => unknown> = {};
    const AppRegistry = {
        registerComponent(appKey: string, provider: () => unknown) { registered[appKey] = provider; return appKey; },
        runApplication() { }
    };
    patchAppRegistry(AppRegistry, before);
    function DiscordRoot() { return null; }
    AppRegistry.registerComponent("Discord", () => DiscordRoot);

    const Wrapped = registered.Discord() as (props: unknown) => any;
    assert.notEqual(Wrapped, DiscordRoot);
    assert.equal((Wrapped as any).displayName, "Nexcord(DiscordRoot)");
    const tree = Wrapped({ rootTag: 1 });
    assert.equal(tree.type, Symbol.for("react.fragment"));
    // 1 つめはテーマの背景の画像（Discord の画面の後ろ）、2 つめが Discord、その後に Nexcord の画面
    assert.equal(tree.children[1].type, DiscordRoot);
    assert.deepEqual(tree.children[1].props, { rootTag: 1 });
    assert.match(overlayState().wrapped, /Discord/);

    // 画面がまだ描かれていない（マウントされていない）ときは開けない
    assert.equal(openSettings(), false);
    closeSettings();
    setUIForTesting(undefined, undefined);
});

test("bridge: RN$registerCallableModule に登録し、例外を外に漏らさない", () => {
    let registeredName = "";
    let factory: (() => any) | undefined;
    g.RN$registerCallableModule = (name: string, f: () => unknown) => { registeredName = name; factory = f as () => any; };
    assert.equal(registerBridge({ ok: () => 1, boom: () => { throw new Error("x"); } }), true);
    assert.equal(registeredName, "NexcordBridge");
    const mod = factory!();
    assert.equal(mod.ok(), 1);
    assert.equal(mod.boom(), undefined);
    delete g.RN$registerCallableModule;
    assert.equal(registerBridge({}), false);
});

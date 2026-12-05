/*
Copyright 2026 The InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
    bindingForKey,
    bindingForMouse,
    bindingLabel,
    installPushToTalkKey,
    parseBinding,
    setRecordingBinding,
    typesText,
} from "./PushToTalkKey";
import { writeVoiceSetting } from "./VoiceSettings";

const { state } = vi.hoisted(() => ({ state: { calls: 1 } }));
vi.mock("../stores/CallStore", () => ({
    CallStore: {
        instance: {
            get connectedCalls(): Set<unknown> {
                return new Set(Array.from({ length: state.calls }, (_, i) => i));
            },
        },
    },
}));
// What it is told: whether the call is reached is CallActions' business, tested there
vi.mock("./CallActions", () => ({ performCallAction: vi.fn() }));

describe("the binding", () => {
    it("is a key's place on the keyboard, or a middle or side mouse button", () => {
        expect(bindingForKey({ code: "Backquote" })).toBe("Backquote");
        expect(bindingForKey({ code: "Escape" })).toBeUndefined();
        expect(bindingForKey({ code: "Tab" })).toBeUndefined();
        expect(bindingForKey({ code: "" })).toBeUndefined();
        expect(bindingForMouse({ button: 0 })).toBeUndefined();
        expect(bindingForMouse({ button: 1 })).toBe("Mouse2");
        expect(bindingForMouse({ button: 2 })).toBeUndefined();
        expect(bindingForMouse({ button: 3 })).toBe("Mouse4");
        expect(bindingForMouse({ button: 4 })).toBe("Mouse5");
    });

    it("is read defensively, as the call writes it too", () => {
        expect(parseBinding("KeyV")).toBe("KeyV");
        expect(parseBinding("Mouse4")).toBe("Mouse4");
        for (const bogus of ["", "Mouse1", "Mouse3", "Escape", "Key V", "<script>", 5, null, undefined, "x".repeat(41)])
            expect(parseBinding(bogus)).toBeNull();
    });

    it("is shown as the keyboard writes it", () => {
        expect(bindingLabel("KeyV")).toBe("V");
        expect(bindingLabel("Digit4")).toBe("4");
        expect(bindingLabel("Numpad0")).toBe("Num 0");
        expect(bindingLabel("Backquote")).toBe("`");
        expect(bindingLabel("ControlRight")).toBe("Right Ctrl");
        expect(bindingLabel("Mouse4")).toBe("Mouse button 4");
        expect(bindingLabel("F13")).toBe("F13");
        // On a German keyboard the key right of T is Z
        expect(bindingLabel("KeyY", new Map([["KeyY", "z"]]))).toBe("Z");
    });

    it("knows which keys type", () => {
        expect(typesText("KeyA")).toBe(true);
        expect(typesText("Space")).toBe(true);
        expect(typesText("Backquote")).toBe(true);
        expect(typesText("F13")).toBe(false);
        expect(typesText("ControlRight")).toBe(false);
        expect(typesText("Mouse4")).toBe(false);
    });
});

describe("push to talk on the app's page", () => {
    let perform: ReturnType<typeof vi.fn<(action: "ptt-down" | "ptt-up", detail: { at: number }) => void>>;
    let remove: () => void;
    const key = (type: "keydown" | "keyup", code: string, init: KeyboardEventInit = {}): KeyboardEvent => {
        const event = new KeyboardEvent(type, { code, bubbles: true, cancelable: true, ...init });
        document.body.dispatchEvent(event);
        return event;
    };
    const mouse = (type: "mousedown" | "mouseup" | "auxclick", button: number): MouseEvent => {
        const event = new MouseEvent(type, { button, bubbles: true, cancelable: true });
        document.body.dispatchEvent(event);
        return event;
    };
    const actions = (): string[] => perform.mock.calls.map(([action]) => action);

    beforeEach(() => {
        state.calls = 1;
        writeVoiceSetting("inputMode", "push-to-talk");
        writeVoiceSetting("pushToTalkKey", "F13");
        perform = vi.fn<(action: "ptt-down" | "ptt-up", detail: { at: number }) => void>();
        remove = installPushToTalkKey(window, perform);
    });
    afterEach(() => {
        remove();
        localStorage.clear();
        document.body.replaceChildren();
    });

    it("presses on the key going down and lets go on it coming up, once each, with when", () => {
        const down = key("keydown", "F13");
        key("keydown", "F13", { repeat: true });
        key("keydown", "F13", { repeat: true });
        key("keyup", "F13");
        expect(actions()).toEqual(["ptt-down", "ptt-up"]);
        expect(down.defaultPrevented).toBe(true);
        const [, detail] = perform.mock.calls[0];
        expect(detail.at).toBeCloseTo(performance.timeOrigin + down.timeStamp, 3);
        expect(perform.mock.calls[1][1].at).toBeGreaterThanOrEqual(detail.at);
    });

    it("leaves other keys alone", () => {
        const other = key("keydown", "KeyA");
        key("keyup", "KeyA");
        expect(perform).not.toHaveBeenCalled();
        expect(other.defaultPrevented).toBe(false);
    });

    it("does nothing in voice activity, without a key, or without a call", () => {
        writeVoiceSetting("inputMode", "voice-activity");
        key("keydown", "F13");
        writeVoiceSetting("inputMode", "push-to-talk");
        writeVoiceSetting("pushToTalkKey", null);
        key("keydown", "F13");
        writeVoiceSetting("pushToTalkKey", "F13");
        state.calls = 0;
        const event = key("keydown", "F13");
        expect(perform).not.toHaveBeenCalled();
        expect(event.defaultPrevented).toBe(false);
    });

    it("follows a key bound in the call, at once", () => {
        writeVoiceSetting("pushToTalkKey", "ControlRight");
        key("keydown", "F13");
        key("keydown", "ControlRight");
        expect(actions()).toEqual(["ptt-down"]);
    });

    it("leaves a key that types to a text field with the focus, but not one that does not type", () => {
        writeVoiceSetting("pushToTalkKey", "Backquote");
        const field = document.createElement("textarea");
        document.body.appendChild(field);
        field.focus();
        const typed = key("keydown", "Backquote");
        expect(typed.defaultPrevented).toBe(false);
        expect(perform).not.toHaveBeenCalled();
        writeVoiceSetting("pushToTalkKey", "F13");
        key("keydown", "F13");
        expect(actions()).toEqual(["ptt-down"]);
    });

    it("is not pressed while a new key is being recorded", () => {
        setRecordingBinding(true);
        key("keydown", "F13");
        setRecordingBinding(false);
        expect(perform).not.toHaveBeenCalled();
    });

    it("takes a side mouse button, which then does not go back in the history", () => {
        writeVoiceSetting("pushToTalkKey", "Mouse4");
        const down = mouse("mousedown", 3);
        const up = mouse("mouseup", 3);
        const click = mouse("auxclick", 3);
        expect(actions()).toEqual(["ptt-down", "ptt-up"]);
        expect([down, up, click].every((e) => e.defaultPrevented)).toBe(true);
        expect(mouse("mousedown", 0).defaultPrevented).toBe(false);
    });

    it("lets go when the window loses the focus, which hears no key-up then", () => {
        key("keydown", "F13");
        window.dispatchEvent(new Event("blur"));
        key("keyup", "F13");
        expect(actions()).toEqual(["ptt-down", "ptt-up"]);
    });

    it("lets go when it is removed", () => {
        key("keydown", "F13");
        remove();
        remove = (): void => {};
        key("keyup", "F13");
        expect(actions()).toEqual(["ptt-down", "ptt-up"]);
    });
});

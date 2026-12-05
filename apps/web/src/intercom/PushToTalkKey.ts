/*
Copyright 2026 The InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { CallStore } from "../stores/CallStore";
import { performCallAction } from "./CallActions";
import { readVoiceSetting } from "./VoiceSettings";

/**
 * The key or mouse button push to talk is held with, as the call keeps it (its
 * `src/voice/keybind.ts`, of which this is the copy for the app around the call): a key is its
 * `KeyboardEvent.code`, the place on the keyboard whatever the layout; a mouse button is `Mouse`
 * and its number (`Mouse4` is the "back" side button).
 */
export type KeyBinding = string;

/** The mouse buttons that can be bound: the middle one and the side buttons. Not the left and right ones. */
const BINDABLE_MOUSE_BUTTONS = new Set([1, 3, 4]);

/** What is never bound: what leaves the recording, and what the system keeps. */
const UNBINDABLE_CODES = new Set(["Escape", "Tab", "MetaLeft", "MetaRight"]);

/** The binding a key press makes, if it can be one. */
export function bindingForKey(event: Pick<KeyboardEvent, "code">): KeyBinding | undefined {
    if (!event.code || UNBINDABLE_CODES.has(event.code)) return undefined;
    return event.code;
}

/** The binding a mouse button makes, if it can be one. */
export function bindingForMouse(event: Pick<MouseEvent, "button">): KeyBinding | undefined {
    return BINDABLE_MOUSE_BUTTONS.has(event.button) ? `Mouse${event.button + 1}` : undefined;
}

/** Whether an event is the bound key or button. */
export function matchesBinding(
    binding: KeyBinding | null | undefined,
    event: Pick<KeyboardEvent, "code"> | Pick<MouseEvent, "button">,
): boolean {
    if (!binding) return false;
    if ("code" in event) return event.code === binding;
    return bindingForMouse(event) === binding;
}

/** Whether a valid binding was read from the settings. */
export function parseBinding(value: unknown): KeyBinding | null {
    if (typeof value !== "string" || value.length === 0 || value.length > 40) return null;
    if (/^Mouse\d$/.test(value)) return BINDABLE_MOUSE_BUTTONS.has(Number(value.slice(5)) - 1) ? value : null;
    return /^[A-Za-z0-9]+$/.test(value) && !UNBINDABLE_CODES.has(value) ? value : null;
}

/**
 * Whether the key types something into a text field: then it is left to the field while one has
 * the focus, and push to talk is not pressed by typing.
 */
export function typesText(binding: KeyBinding): boolean {
    return /^(Key[A-Z]|Digit\d|Numpad\d|Space|Minus|Equal|Bracket(Left|Right)|Backslash|Semicolon|Quote|Backquote|Comma|Period|Slash|IntlBackslash|NumpadDecimal|NumpadAdd|NumpadSubtract|NumpadMultiply|NumpadDivide)$/.test(
        binding,
    );
}

const NAMED: Record<string, string> = {
    Space: "Space",
    Backquote: "`",
    Minus: "-",
    Equal: "=",
    BracketLeft: "[",
    BracketRight: "]",
    Backslash: "\\",
    IntlBackslash: "\\",
    Semicolon: ";",
    Quote: "'",
    Comma: ",",
    Period: ".",
    Slash: "/",
    ControlLeft: "Left Ctrl",
    ControlRight: "Right Ctrl",
    ShiftLeft: "Left Shift",
    ShiftRight: "Right Shift",
    AltLeft: "Left Alt",
    AltRight: "Right Alt",
    CapsLock: "Caps Lock",
    ContextMenu: "Menu",
    ScrollLock: "Scroll Lock",
    Pause: "Pause",
    Insert: "Insert",
    Delete: "Delete",
    Home: "Home",
    End: "End",
    PageUp: "Page Up",
    PageDown: "Page Down",
    ArrowUp: "↑",
    ArrowDown: "↓",
    ArrowLeft: "←",
    ArrowRight: "→",
    Backspace: "Backspace",
    Enter: "Enter",
    NumpadEnter: "Num Enter",
    NumLock: "Num Lock",
    Mouse2: "Middle mouse button",
    Mouse4: "Mouse button 4",
    Mouse5: "Mouse button 5",
};

/**
 * How a binding is shown. A letter or digit key is shown as the keyboard's layout writes it where
 * the browser says (`layout`), otherwise as on a US keyboard.
 */
export function bindingLabel(binding: KeyBinding, layout?: ReadonlyMap<string, string>): string {
    const fromLayout = layout?.get(binding);
    if (fromLayout && fromLayout.trim() !== "" && fromLayout.length <= 2) return fromLayout.toUpperCase();
    const named = NAMED[binding];
    if (named !== undefined) return named;
    const key = /^Key([A-Z])$/.exec(binding);
    if (key) return key[1];
    const digit = /^Digit(\d)$/.exec(binding);
    if (digit) return digit[1];
    const numpad = /^Numpad(.+)$/.exec(binding);
    if (numpad) return `Num ${numpad[1]}`;
    return binding;
}

let recording = false;

/** While a binding is being recorded, a press of the bound key is the new binding and not push to talk. */
export function setRecordingBinding(on: boolean): void {
    recording = on;
}

/** Whether an element takes typed text: a field, a text area, the composer. */
function isTextEntry(element: Element | null): boolean {
    if (!(element instanceof HTMLElement)) return false;
    if (element.isContentEditable || element instanceof HTMLTextAreaElement || element instanceof HTMLSelectElement)
        return true;
    if (!(element instanceof HTMLInputElement)) return false;
    return !["button", "checkbox", "radio", "range", "submit", "reset", "color", "file", "image"].includes(
        element.type,
    );
}

/** When an event happened, in milliseconds since 1970, as the command line's presses say it too. */
function eventTime(event: Event): number {
    return performance.timeOrigin + event.timeStamp;
}

/**
 * Push to talk with the bound key or mouse button while the app's own page has the focus: the call
 * is told, as by the desktop app's `--ptt-down` / `--ptt-up`. The call's frame listens for the same
 * key itself while it has the focus, as key presses inside a frame do not come by here.
 *
 * Only in push to talk, with a key bound and a call on. A key that types is left to a text field
 * that has the focus (the composer, a search); a side mouse button bound to push to talk does not
 * also go back in the room history. A window that loses the focus hears no key-up, so it lets go.
 * @returns what removes the listeners again
 */
export function installPushToTalkKey(
    target: Window = window,
    perform: (action: "ptt-down" | "ptt-up", detail: { at: number }) => void = (action, detail) =>
        void performCallAction(action, "keyboard", detail),
): () => void {
    let held = false;
    const binding = (): KeyBinding | null =>
        readVoiceSetting("inputMode") === "push-to-talk" ? parseBinding(readVoiceSetting("pushToTalkKey")) : null;
    const active = (): boolean => CallStore.instance.connectedCalls.size > 0;
    const press = (event: Event): void => {
        event.preventDefault();
        event.stopPropagation();
        if (held) return;
        held = true;
        perform("ptt-down", { at: eventTime(event) });
    };
    const release = (event?: Event): void => {
        if (!held) return;
        held = false;
        perform("ptt-up", { at: event ? eventTime(event) : Date.now() });
    };

    const onKeyDown = (event: KeyboardEvent): void => {
        const bound = binding();
        if (!bound || recording || !matchesBinding(bound, event) || !active()) return;
        if (typesText(bound) && isTextEntry(target.document.activeElement)) return;
        press(event);
    };
    const onKeyUp = (event: KeyboardEvent): void => {
        if (held && matchesBinding(binding(), event)) release(event);
    };
    const onMouseDown = (event: MouseEvent): void => {
        const bound = binding();
        if (!bound || recording || !matchesBinding(bound, event) || !active()) return;
        press(event);
    };
    const onMouseUp = (event: MouseEvent): void => {
        if (!matchesBinding(binding(), event)) return;
        // The back and forward buttons go back and forward on their release
        event.preventDefault();
        release(event);
    };
    const onAuxClick = (event: MouseEvent): void => {
        if (matchesBinding(binding(), event)) event.preventDefault();
    };
    const onBlur = (): void => release();

    target.addEventListener("keydown", onKeyDown, true);
    target.addEventListener("keyup", onKeyUp, true);
    target.addEventListener("mousedown", onMouseDown, true);
    target.addEventListener("mouseup", onMouseUp, true);
    target.addEventListener("auxclick", onAuxClick, true);
    target.addEventListener("blur", onBlur);
    return () => {
        target.removeEventListener("keydown", onKeyDown, true);
        target.removeEventListener("keyup", onKeyUp, true);
        target.removeEventListener("mousedown", onMouseDown, true);
        target.removeEventListener("mouseup", onMouseUp, true);
        target.removeEventListener("auxclick", onAuxClick, true);
        target.removeEventListener("blur", onBlur);
        release();
    };
}

/*
Copyright 2026 The InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { useCallback, useSyncExternalStore } from "react";

/**
 * The voice settings of Lattice's calls: how the microphone is sent (voice activity or push to
 * talk), its sensitivity, push to talk's key, and how much noise is taken out. The call keeps them
 * (its `src/settings/settings.ts`) in this page's local storage, which it shares, being served
 * from the same origin; this is the same storage, read and written from Settings → Voice & Video.
 * A change on either side applies on the other at once: the browser tells the other document by a
 * `storage` event.
 */
export const VOICE_SETTINGS = {
    noiseSuppression: "intercom-noise-suppression",
    inputMode: "intercom-input-mode",
    inputSensitivityAuto: "intercom-input-sensitivity-auto",
    inputSensitivityDb: "intercom-input-sensitivity-db",
    pushToTalkKey: "intercom-ptt-key",
    pushToTalkReleaseDelay: "intercom-ptt-release-delay",
    pushToTalkSounds: "intercom-ptt-sounds",
} as const;

export type VoiceSettingName = keyof typeof VOICE_SETTINGS;
export type NoiseSuppressionLevel = "off" | "standard" | "strong";
export type InputMode = "voice-activity" | "push-to-talk";

interface VoiceSettingValues {
    noiseSuppression: NoiseSuppressionLevel;
    inputMode: InputMode;
    inputSensitivityAuto: boolean;
    inputSensitivityDb: number;
    pushToTalkKey: string | null;
    pushToTalkReleaseDelay: number;
    pushToTalkSounds: boolean;
}

/** The sensitivity's range, as the call's gate takes it, in dBFS. */
export const MIN_THRESHOLD_DB = -100;
export const MAX_THRESHOLD_DB = 0;
/** The longest release delay of push to talk, in ms. */
export const MAX_RELEASE_DELAY_MS = 1000;

/** The call's key for a setting: it prefixes its own names. */
function storageKey(name: VoiceSettingName): string {
    return `matrix-setting-${VOICE_SETTINGS[name]}`;
}

function readStored(key: string): unknown {
    try {
        const stored = localStorage.getItem(key);
        return stored === null ? undefined : JSON.parse(stored);
    } catch {
        return undefined;
    }
}

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));

/**
 * A setting as the call reads it, with its default where nothing (or nothing valid) is stored. The
 * call writes these too, maybe a later version of it: anything unknown is read as the default.
 */
export function readVoiceSetting<N extends VoiceSettingName>(name: N): VoiceSettingValues[N] {
    const stored = readStored(storageKey(name));
    let value: VoiceSettingValues[VoiceSettingName];
    switch (name) {
        case "noiseSuppression":
            value =
                stored === "off" || stored === "standard" || stored === "strong"
                    ? stored
                    : // As the call starts: from the old on/off switch of its developer settings
                      readStored("matrix-setting-noise-suppression") === false
                      ? "off"
                      : "standard";
            break;
        case "inputMode":
            value = stored === "push-to-talk" ? "push-to-talk" : "voice-activity";
            break;
        case "inputSensitivityAuto":
            value = stored !== false;
            break;
        case "inputSensitivityDb":
            value =
                typeof stored === "number" && Number.isFinite(stored)
                    ? clamp(Math.round(stored), MIN_THRESHOLD_DB, MAX_THRESHOLD_DB)
                    : -50;
            break;
        case "pushToTalkKey":
            value = typeof stored === "string" && stored.length > 0 ? stored : null;
            break;
        case "pushToTalkReleaseDelay":
            value =
                typeof stored === "number" && Number.isFinite(stored) ? clamp(stored, 0, MAX_RELEASE_DELAY_MS) : 200;
            break;
        case "pushToTalkSounds":
            value = stored !== false;
            break;
    }
    return value as VoiceSettingValues[N];
}

const listeners = new Set<() => void>();

/** Keeps a setting, where the call (in its frame) takes it at once. */
export function writeVoiceSetting<N extends VoiceSettingName>(name: N, value: VoiceSettingValues[N]): void {
    try {
        localStorage.setItem(storageKey(name), JSON.stringify(value));
    } catch {
        // Storage that is full or refused: the setting stays as it was
    }
    // The browser tells other documents, not this one
    for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
    listeners.add(listener);
    const onStorage = (event: StorageEvent): void => {
        if (event.key === null || event.key.startsWith("matrix-setting-")) listener();
    };
    window.addEventListener("storage", onStorage);
    return () => {
        listeners.delete(listener);
        window.removeEventListener("storage", onStorage);
    };
}

/** A voice setting and what changes it; follows changes made in the call. */
export function useVoiceSetting<N extends VoiceSettingName>(
    name: N,
): [VoiceSettingValues[N], (value: VoiceSettingValues[N]) => void] {
    // A string, so that an unchanged setting is the same snapshot
    const snapshot = useSyncExternalStore(subscribe, () => JSON.stringify(readVoiceSetting(name)));
    const set = useCallback((value: VoiceSettingValues[N]) => writeVoiceSetting(name, value), [name]);
    return [JSON.parse(snapshot) as VoiceSettingValues[N], set];
}

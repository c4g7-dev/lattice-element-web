/*
Copyright 2026 The InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import { afterEach, describe, expect, it } from "vitest";
import { act, renderHook } from "test-utils-rtl";

import { readVoiceSetting, useVoiceSetting, writeVoiceSetting } from "./VoiceSettings";
import { autoThresholdDb, loudestWindowDb, meterPercent, NoiseFloor } from "./MicrophoneLevel";

afterEach(() => localStorage.clear());

describe("the voice settings", () => {
    it("start as the call starts them", () => {
        expect(readVoiceSetting("noiseSuppression")).toBe("standard");
        expect(readVoiceSetting("inputMode")).toBe("voice-activity");
        expect(readVoiceSetting("inputSensitivityAuto")).toBe(true);
        expect(readVoiceSetting("inputSensitivityDb")).toBe(-50);
        expect(readVoiceSetting("pushToTalkKey")).toBeNull();
        expect(readVoiceSetting("pushToTalkReleaseDelay")).toBe(200);
        expect(readVoiceSetting("pushToTalkSounds")).toBe(true);
        // From the call's old switch, where it was turned off
        localStorage.setItem("matrix-setting-noise-suppression", "false");
        expect(readVoiceSetting("noiseSuppression")).toBe("off");
    });

    it("are kept where the call reads them, as JSON", () => {
        writeVoiceSetting("noiseSuppression", "strong");
        writeVoiceSetting("inputMode", "push-to-talk");
        writeVoiceSetting("pushToTalkKey", "Mouse4");
        writeVoiceSetting("inputSensitivityDb", -42);
        expect(localStorage.getItem("matrix-setting-intercom-noise-suppression")).toBe('"strong"');
        expect(localStorage.getItem("matrix-setting-intercom-input-mode")).toBe('"push-to-talk"');
        expect(localStorage.getItem("matrix-setting-intercom-ptt-key")).toBe('"Mouse4"');
        expect(localStorage.getItem("matrix-setting-intercom-input-sensitivity-db")).toBe("-42");
    });

    it("are read defensively: what is not valid is the default", () => {
        localStorage.setItem("matrix-setting-intercom-noise-suppression", '"loud"');
        localStorage.setItem("matrix-setting-intercom-input-mode", "{not json");
        localStorage.setItem("matrix-setting-intercom-input-sensitivity-db", "-500");
        localStorage.setItem("matrix-setting-intercom-ptt-release-delay", '"long"');
        localStorage.setItem("matrix-setting-intercom-ptt-key", "5");
        expect(readVoiceSetting("noiseSuppression")).toBe("standard");
        expect(readVoiceSetting("inputMode")).toBe("voice-activity");
        expect(readVoiceSetting("inputSensitivityDb")).toBe(-100);
        expect(readVoiceSetting("pushToTalkReleaseDelay")).toBe(200);
        expect(readVoiceSetting("pushToTalkKey")).toBeNull();
    });

    it("follow a change made here and one made in the call", () => {
        const { result } = renderHook(() => useVoiceSetting("inputMode"));
        expect(result.current[0]).toBe("voice-activity");
        act(() => result.current[1]("push-to-talk"));
        expect(result.current[0]).toBe("push-to-talk");
        // The call writes in its frame: this document hears of it by a storage event
        act(() => {
            localStorage.setItem("matrix-setting-intercom-input-mode", '"voice-activity"');
            window.dispatchEvent(new StorageEvent("storage", { key: "matrix-setting-intercom-input-mode" }));
        });
        expect(result.current[0]).toBe("voice-activity");
    });
});

describe("the level meter", () => {
    it("hears the loudest 2.5 ms, as the call's gate does", () => {
        const samples = new Float32Array(1024);
        expect(loudestWindowDb(samples, 48000)).toBe(-120);
        // A click of 120 samples at 0.5 in 1024 of silence
        samples.fill(0.5, 480, 600);
        expect(loudestWindowDb(samples, 48000)).toBeCloseTo(20 * Math.log10(0.5), 5);
    });

    it("follows the room's noise and finds the threshold the call would", () => {
        const floor = new NoiseFloor();
        expect(floor.db).toBeUndefined();
        let at = 0;
        // Speech at -20 dB with pauses at -60 dB, a frame every 16 ms for 3 s
        for (; at < 3000; at += 16) floor.push(at % 500 < 150 ? -60 : -20, at);
        expect(floor.db).toBeCloseTo(-58, 0);
        expect(autoThresholdDb(floor.db!)).toBeCloseTo(-44, 0);
        // Digital silence (a muted microphone) is not the room
        for (; at < 6000; at += 16) floor.push(-130, at);
        expect(floor.db).toBeCloseTo(-58, 0);
        // Within its bounds
        expect(autoThresholdDb(-100)).toBe(-70);
        expect(autoThresholdDb(-10)).toBe(-26);
    });

    it("places a level between -100 and 0 dB", () => {
        expect(meterPercent(-100)).toBe(0);
        expect(meterPercent(-150)).toBe(0);
        expect(meterPercent(-50)).toBe(50);
        expect(meterPercent(6)).toBe(100);
    });
});

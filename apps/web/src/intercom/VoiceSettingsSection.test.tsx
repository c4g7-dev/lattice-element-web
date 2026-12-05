/*
Copyright 2026 The InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import React from "react";
import { act, fireEvent, render, screen } from "test-utils-rtl";
import userEvent from "@testing-library/user-event";
import { Root as Form } from "@vector-im/compound-web";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { VoiceSettingsSection } from "./VoiceSettingsSection";
import { readVoiceSetting, writeVoiceSetting } from "./VoiceSettings";
import { type MicrophoneLevel } from "./MicrophoneLevel";

// The meter's capture is the browser's: what it shows is set here
const { meter } = vi.hoisted(() => ({
    meter: { level: null as MicrophoneLevel | null, enabled: [] as boolean[] },
}));
vi.mock("./MicrophoneLevel", async (importOriginal) => ({
    ...(await importOriginal<typeof import("./MicrophoneLevel")>()),
    useMicrophoneLevel: (_device: unknown, enabled: boolean): MicrophoneLevel | null => {
        meter.enabled.push(enabled);
        return meter.level;
    },
}));
vi.mock("../MediaDeviceHandler", () => ({ default: { getAudioInput: (): string => "mic-1" } }));

function renderSection(globalPushToTalk = true, onNoiseSuppressionChange = vi.fn()): void {
    render(
        <Form>
            <VoiceSettingsSection
                globalPushToTalk={globalPushToTalk}
                onNoiseSuppressionChange={onNoiseSuppressionChange}
            />
        </Form>,
    );
}

beforeEach(() => {
    meter.level = null;
    meter.enabled = [];
});
afterEach(() => localStorage.clear());

describe("VoiceSettingsSection", () => {
    it("starts with voice activity, its meter and the threshold found from the room's noise", () => {
        meter.level = { levelDb: -30, noiseFloorDb: -58 };
        renderSection();
        expect(screen.getByRole("radio", { name: /^Voice activity/ })).toBeChecked();
        expect(screen.getByRole("switch", { name: /Automatically determine input sensitivity/ })).toBeChecked();
        const bar = screen.getByRole("meter", { name: "Microphone level" });
        expect(bar).toHaveAttribute("aria-valuenow", "-30");
        // -58 dB of noise: the call opens at -44 dB, 56 % along
        expect(parseFloat(screen.getByTestId("lattice-voice-threshold").style.left)).toBeCloseTo(56, 5);
        expect(bar.firstElementChild).toHaveClass("mx_LatticeVoice_level_open");
        expect(screen.queryByRole("slider")).toBeNull();
        expect(meter.enabled.every(Boolean)).toBe(true);
    });

    it("sets the threshold by hand once automatic is off, where the call reads it", async () => {
        meter.level = { levelDb: -55, noiseFloorDb: -70 };
        renderSection();
        await userEvent.click(screen.getByRole("switch", { name: /Automatically determine input sensitivity/ }));
        expect(readVoiceSetting("inputSensitivityAuto")).toBe(false);
        const slider = screen.getByRole("slider", { name: "Input sensitivity" });
        fireEvent.change(slider, { target: { value: "-60" } });
        expect(localStorage.getItem("matrix-setting-intercom-input-sensitivity-db")).toBe("-60");
        expect(screen.getByText("-60 dB")).toBeInTheDocument();
        // -55 dB is above -60 dB: it would go through
        expect(screen.getByRole("meter").firstElementChild).toHaveClass("mx_LatticeVoice_level_open");
    });

    it("records push to talk's key, says how to hold it from outside, and sets the release delay", async () => {
        renderSection(true);
        await userEvent.click(screen.getByRole("radio", { name: /^Push to talk/ }));
        expect(readVoiceSetting("inputMode")).toBe("push-to-talk");
        expect(screen.queryByRole("meter")).toBeNull();
        expect(screen.getByText(/--ptt-down/)).toBeInTheDocument();

        await userEvent.click(screen.getByTestId("lattice-ptt-key"));
        expect(screen.getByTestId("lattice-ptt-key")).toHaveTextContent("Press a key or mouse button…");
        await userEvent.keyboard("{Escape}");
        expect(readVoiceSetting("pushToTalkKey")).toBeNull();
        await userEvent.click(screen.getByTestId("lattice-ptt-key"));
        await userEvent.keyboard("[F13]");
        expect(readVoiceSetting("pushToTalkKey")).toBe("F13");
        expect(screen.getByTestId("lattice-ptt-key")).toHaveTextContent("F13");

        const delay = screen.getByRole("slider", { name: "Release delay" });
        expect(delay).toHaveValue("200");
        fireEvent.change(delay, { target: { value: "350" } });
        expect(readVoiceSetting("pushToTalkReleaseDelay")).toBe(350);
        expect(screen.getByText("350 ms")).toBeInTheDocument();

        await userEvent.click(screen.getByRole("switch", { name: /Play a sound/ }));
        expect(readVoiceSetting("pushToTalkSounds")).toBe(false);
        await userEvent.click(screen.getByRole("button", { name: "Remove" }));
        expect(readVoiceSetting("pushToTalkKey")).toBeNull();
    });

    it("says in a browser that the key works while the window has the focus", () => {
        writeVoiceSetting("inputMode", "push-to-talk");
        renderSection(false);
        expect(screen.queryByText(/--ptt-down/)).toBeNull();
        expect(screen.getByText(/Hold it to talk while .* has the focus/)).toBeInTheDocument();
    });

    it("picks the noise suppression and tells the app's own switch", async () => {
        const onChange = vi.fn();
        renderSection(true, onChange);
        expect(screen.getByRole("radio", { name: /^Standard/ })).toBeChecked();
        await userEvent.click(screen.getByRole("radio", { name: /^Strong/ }));
        expect(readVoiceSetting("noiseSuppression")).toBe("strong");
        expect(onChange).toHaveBeenLastCalledWith("strong");
        await userEvent.click(screen.getByRole("radio", { name: /^Off/ }));
        expect(onChange).toHaveBeenLastCalledWith("off");
    });

    it("shows a change made in the call at once", () => {
        renderSection();
        act(() => {
            localStorage.setItem("matrix-setting-intercom-input-mode", '"push-to-talk"');
            window.dispatchEvent(new StorageEvent("storage", { key: "matrix-setting-intercom-input-mode" }));
        });
        expect(screen.getByRole("radio", { name: /^Push to talk/ })).toBeChecked();
    });
});

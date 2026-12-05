/*
Copyright 2026 The InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import React, { type JSX, useEffect, useId, useMemo, useState } from "react";
import { Button, HelpMessage, InlineField, Label, RadioControl, SettingsToggleInput } from "@vector-im/compound-web";
import classNames from "classnames";

import { _t } from "../languageHandler";
import SdkConfig from "../SdkConfig";
import MediaDeviceHandler from "../MediaDeviceHandler";
import { SettingsSubsection } from "../components/views/settings/shared/SettingsSubsection";
import {
    type InputMode,
    MAX_RELEASE_DELAY_MS,
    MAX_THRESHOLD_DB,
    MIN_THRESHOLD_DB,
    type NoiseSuppressionLevel,
    useVoiceSetting,
} from "./VoiceSettings";
import { bindingForKey, bindingForMouse, bindingLabel, parseBinding, setRecordingBinding } from "./PushToTalkKey";
import { autoThresholdDb, meterPercent, useMicrophoneLevel } from "./MicrophoneLevel";

interface Props {
    /** Whether the desktop app's `--ptt-down` / `--ptt-up` can hold push to talk from outside. */
    globalPushToTalk: boolean;
    /**
     * Called with the noise suppression chosen: the app's own switch of it (for voice messages
     * and legacy calls) follows it, on for Standard and Strong.
     */
    onNoiseSuppressionChange?: (level: NoiseSuppressionLevel) => void;
}

/**
 * Settings → Voice & Video, Lattice's part: how the microphone is sent in a call (voice activity
 * with its sensitivity and a level meter, or push to talk with its key) and how much noise is taken
 * out. The same settings are in the call's own settings: both keep them in the same storage, so a
 * change in one shows in the other, and applies to a call that is on, at once.
 */
export function VoiceSettingsSection({ globalPushToTalk, onNoiseSuppressionChange }: Props): JSX.Element {
    const [mode, setMode] = useVoiceSetting("inputMode");
    const id = useId();
    const modes: [InputMode, string, string][] = [
        ["voice-activity", _t("intercom|voice|voice_activity"), _t("intercom|voice|voice_activity_description")],
        ["push-to-talk", _t("intercom|voice|push_to_talk"), _t("intercom|voice|push_to_talk_description")],
    ];
    return (
        <div className="mx_LatticeVoice" data-testid="lattice-voice-settings">
            <SettingsSubsection heading={_t("intercom|voice|input_mode")} stretchContent>
                {modes.map(([value, label, description]) => (
                    <InlineField
                        key={value}
                        name={`${id}-mode`}
                        control={
                            <RadioControl
                                name={`${id}-mode`}
                                value={value}
                                checked={mode === value}
                                onChange={() => setMode(value)}
                            />
                        }
                    >
                        <Label>{label}</Label>
                        <HelpMessage>{description}</HelpMessage>
                    </InlineField>
                ))}
            </SettingsSubsection>
            {mode === "push-to-talk" ? (
                <PushToTalkSettings globalPushToTalk={globalPushToTalk} />
            ) : (
                <SensitivitySettings />
            )}
            <NoiseSuppressionSettings onChange={onNoiseSuppressionChange} />
        </div>
    );
}

function SensitivitySettings(): JSX.Element {
    const [auto, setAuto] = useVoiceSetting("inputSensitivityAuto");
    const [threshold, setThreshold] = useVoiceSetting("inputSensitivityDb");
    const [noiseSuppression] = useVoiceSetting("noiseSuppression");
    const level = useMicrophoneLevel(MediaDeviceHandler.getAudioInput(), true, noiseSuppression === "standard");
    const shownThreshold = auto
        ? level?.noiseFloorDb === undefined
            ? null
            : autoThresholdDb(level.noiseFloorDb)
        : threshold;
    const open = level !== null && shownThreshold !== null && level.levelDb >= shownThreshold;
    const levelDb = level?.levelDb ?? MIN_THRESHOLD_DB;
    return (
        <SettingsSubsection heading={_t("intercom|voice|input_sensitivity")} stretchContent>
            <SettingsToggleInput
                name="lattice-voice-auto-sensitivity"
                label={_t("intercom|voice|auto_sensitivity")}
                helpMessage={_t("intercom|voice|auto_sensitivity_description")}
                checked={auto}
                onChange={(e) => setAuto(e.target.checked)}
            />
            {/* The slider under the meter, as wide as it: its thumb sits on the line it sets */}
            <div className="mx_LatticeVoice_sliderRow">
                <div className={classNames("mx_LatticeVoice_track", { mx_LatticeVoice_track_manual: !auto })}>
                    <div
                        className="mx_LatticeVoice_meter"
                        role="meter"
                        aria-label={_t("intercom|voice|level")}
                        aria-valuemin={MIN_THRESHOLD_DB}
                        aria-valuemax={MAX_THRESHOLD_DB}
                        aria-valuenow={Math.round(Math.max(MIN_THRESHOLD_DB, levelDb))}
                        data-testid="lattice-voice-meter"
                    >
                        <div
                            className={classNames("mx_LatticeVoice_level", { mx_LatticeVoice_level_open: open })}
                            style={{ width: `${meterPercent(levelDb)}%` }}
                        />
                        {shownThreshold !== null && (
                            <div
                                className="mx_LatticeVoice_threshold"
                                style={{ left: `${meterPercent(shownThreshold)}%` }}
                                data-testid="lattice-voice-threshold"
                            />
                        )}
                    </div>
                    {!auto && (
                        <input
                            type="range"
                            className="mx_LatticeVoice_slider"
                            aria-label={_t("intercom|voice|input_sensitivity")}
                            min={MIN_THRESHOLD_DB}
                            max={MAX_THRESHOLD_DB}
                            step={1}
                            value={threshold}
                            onChange={(e) => setThreshold(Number(e.target.value))}
                        />
                    )}
                </div>
                {!auto && (
                    <span className="mx_LatticeVoice_value">{_t("intercom|voice|decibels", { value: threshold })}</span>
                )}
            </div>
            <p className="mx_LatticeVoice_hint">
                {auto ? _t("intercom|voice|meter_description") : _t("intercom|voice|manual_sensitivity_description")}
            </p>
        </SettingsSubsection>
    );
}

function PushToTalkSettings({ globalPushToTalk }: { globalPushToTalk: boolean }): JSX.Element {
    const [delay, setDelay] = useVoiceSetting("pushToTalkReleaseDelay");
    const [sounds, setSounds] = useVoiceSetting("pushToTalkSounds");
    const brand = SdkConfig.get().brand;
    return (
        <>
            <SettingsSubsection heading={_t("intercom|voice|shortcut")} stretchContent>
                <KeyBindingRecorder />
                <p className="mx_LatticeVoice_hint">
                    {globalPushToTalk
                        ? _t("intercom|voice|shortcut_description_global", { brand })
                        : _t("intercom|voice|shortcut_description", { brand })}
                </p>
            </SettingsSubsection>
            <SettingsSubsection heading={_t("intercom|voice|release_delay")} stretchContent>
                <div className="mx_LatticeVoice_sliderRow">
                    <input
                        type="range"
                        className="mx_LatticeVoice_slider"
                        aria-label={_t("intercom|voice|release_delay")}
                        min={0}
                        max={MAX_RELEASE_DELAY_MS}
                        step={10}
                        value={delay}
                        onChange={(e) => setDelay(Number(e.target.value))}
                    />
                    <span className="mx_LatticeVoice_value">{_t("intercom|voice|milliseconds", { value: delay })}</span>
                </div>
                <p className="mx_LatticeVoice_hint">{_t("intercom|voice|release_delay_description")}</p>
                <SettingsToggleInput
                    name="lattice-voice-ptt-sounds"
                    label={_t("intercom|voice|ptt_sounds")}
                    checked={sounds}
                    onChange={(e) => setSounds(e.target.checked)}
                />
            </SettingsSubsection>
        </>
    );
}

/** The keyboard's layout, where the browser tells it, for how a key is shown. */
function useKeyboardLayout(): ReadonlyMap<string, string> | undefined {
    const [layout, setLayout] = useState<ReadonlyMap<string, string>>();
    useEffect(() => {
        const keyboard = (
            navigator as Navigator & { keyboard?: { getLayoutMap?: () => Promise<ReadonlyMap<string, string>> } }
        ).keyboard;
        let over = false;
        keyboard
            ?.getLayoutMap?.()
            .then((map) => {
                if (!over) setLayout(map);
            })
            .catch(() => undefined);
        return () => {
            over = true;
        };
    }, []);
    return layout;
}

/** The key push to talk is held with: a click, then the key or mouse button. Escape leaves it as it was. */
export function KeyBindingRecorder(): JSX.Element {
    const [stored, setBinding] = useVoiceSetting("pushToTalkKey");
    const binding = parseBinding(stored);
    const [recording, setRecording] = useState(false);
    const layout = useKeyboardLayout();

    useEffect(() => {
        if (!recording) return;
        setRecordingBinding(true);
        const finish = (value?: string): void => {
            if (value !== undefined) setBinding(value);
            setRecording(false);
        };
        // Ahead of everything else, the dialog's Escape included
        const onKeyDown = (event: KeyboardEvent): void => {
            event.preventDefault();
            event.stopPropagation();
            if (event.code === "Escape") return finish();
            const value = bindingForKey(event);
            if (value !== undefined) finish(value);
        };
        const onMouseDown = (event: MouseEvent): void => {
            const value = bindingForMouse(event);
            if (value === undefined) return;
            event.preventDefault();
            event.stopPropagation();
            finish(value);
        };
        window.addEventListener("keydown", onKeyDown, true);
        window.addEventListener("mousedown", onMouseDown, true);
        return () => {
            window.removeEventListener("keydown", onKeyDown, true);
            window.removeEventListener("mousedown", onMouseDown, true);
            // Its key-up comes after: push to talk lets go only of a key it pressed
            setRecordingBinding(false);
        };
    }, [recording, setBinding]);

    const label = useMemo(() => (binding === null ? null : bindingLabel(binding, layout)), [binding, layout]);

    return (
        <div className="mx_LatticeVoice_binding">
            <Button
                kind="secondary"
                size="md"
                className={classNames("mx_LatticeVoice_key", { mx_LatticeVoice_key_recording: recording })}
                onClick={(e) => {
                    e.preventDefault();
                    setRecording(!recording);
                }}
                aria-live="polite"
                data-testid="lattice-ptt-key"
            >
                {recording ? _t("intercom|voice|press_a_key") : (label ?? _t("intercom|voice|no_shortcut"))}
            </Button>
            {binding !== null && !recording && (
                <Button
                    kind="tertiary"
                    size="md"
                    onClick={(e) => {
                        e.preventDefault();
                        setBinding(null);
                    }}
                >
                    {_t("intercom|voice|remove_shortcut")}
                </Button>
            )}
        </div>
    );
}

function NoiseSuppressionSettings({ onChange }: { onChange?: (level: NoiseSuppressionLevel) => void }): JSX.Element {
    const [level, setLevel] = useVoiceSetting("noiseSuppression");
    const id = useId();
    const options: [NoiseSuppressionLevel, string, string][] = [
        ["off", _t("intercom|voice|ns_off"), _t("intercom|voice|ns_off_description")],
        ["standard", _t("intercom|voice|ns_standard"), _t("intercom|voice|ns_standard_description")],
        ["strong", _t("intercom|voice|ns_strong"), _t("intercom|voice|ns_strong_description")],
    ];
    return (
        <SettingsSubsection heading={_t("intercom|voice|noise_suppression")} stretchContent>
            {options.map(([value, label, description]) => (
                <InlineField
                    key={value}
                    name={`${id}-ns`}
                    control={
                        <RadioControl
                            name={`${id}-ns`}
                            value={value}
                            checked={level === value}
                            onChange={() => {
                                setLevel(value);
                                onChange?.(value);
                            }}
                        />
                    }
                >
                    <Label>{label}</Label>
                    <HelpMessage>{description}</HelpMessage>
                </InlineField>
            ))}
        </SettingsSubsection>
    );
}

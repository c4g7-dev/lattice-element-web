/*
Copyright 2026 The InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import React, { type JSX, useMemo } from "react";
import { type MatrixEvent } from "matrix-js-sdk/src/matrix";
import { Clock, MediaBody, PlayPauseButton } from "@element-hq/web-shared-components";

import Waveform from "../components/views/audio_messages/Waveform";
import { arrayFastResample, arraySeed, arrayTrimFill } from "../utils/arrays";
import { DEFAULT_WAVEFORM, PLAYBACK_WAVEFORM_SAMPLES } from "../audio/consts";

const noop = (): void => {};

/**
 * The bars and the length a voice message's player first shows, taken from the event as Playback
 * and PlaybackClock take them: the waveform the sender's client put in the event, or the default,
 * and the length in its info.
 */
export function voiceMessageFirstLook(mxEvent: MatrixEvent): { heights: number[]; seconds: number } {
    const content = mxEvent.getContent();
    const seed: number[] | undefined = content?.["org.matrix.msc1767.audio"]?.waveform?.map((p: number) => p / 1024);
    const resampled = arrayFastResample(seed ?? DEFAULT_WAVEFORM, PLAYBACK_WAVEFORM_SAMPLES);
    const heights = arrayTrimFill(resampled, PLAYBACK_WAVEFORM_SAMPLES, arraySeed(0, PLAYBACK_WAVEFORM_SAMPLES));
    const durationMs = Number(content?.info?.duration);
    return { heights, seconds: Number.isFinite(durationMs) ? durationMs / 1000 : 0 };
}

/**
 * Lattice: a voice message's player as it first looks (RecordingPlayback in the timeline layout,
 * its play button disabled until the file is decoded), shown while the file is downloaded.
 * Upstream shows a small spinner there, and the player that replaces it is taller and wider, so
 * the messages under it moved when it came in.
 */
export function VoiceMessagePlaceholder({ mxEvent }: Readonly<{ mxEvent: MatrixEvent }>): JSX.Element {
    const { heights, seconds } = useMemo(() => voiceMessageFirstLook(mxEvent), [mxEvent]);
    return (
        <MediaBody
            className="mx_VoiceMessagePrimaryContainer"
            data-testid="recording-playback-placeholder"
            aria-busy="true"
        >
            <PlayPauseButton className="mx_PlayPauseButton" togglePlay={noop} playing={false} disabled />
            <div className="mx_RecordingPlayback_timelineLayoutMiddle">
                <Waveform relHeights={heights} progress={0} />
            </div>
            <Clock seconds={seconds} role="timer" />
        </MediaBody>
    );
}

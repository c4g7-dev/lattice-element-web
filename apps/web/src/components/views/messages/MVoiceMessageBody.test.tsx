/*
 * Copyright 2025 New Vector Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

// @vitest-environment happy-dom

import { EventType, MatrixEvent, Room } from "matrix-js-sdk/src/matrix";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, render, screen } from "test-utils-rtl";
import React from "react";

import { createTestClient } from "test-utils";
import { MockedPlayback } from "../../../audio/__mocks__";
import { type Playback, PlaybackState } from "../../../audio/Playback";
import { PlaybackManager } from "../../../audio/PlaybackManager";
import type { MediaEventHelper } from "../../../utils/MediaEventHelper";
import MVoiceMessageBody from "./MVoiceMessageBody";
import { PlaybackQueue } from "../../../audio/PlaybackQueue";
import { SDKContextClass } from "../../../contexts/SDKContextClass";
import { PLAYBACK_WAVEFORM_SAMPLES } from "../../../audio/consts";

describe("<MVvoiceMessageBody />", () => {
    let event: MatrixEvent;
    beforeEach(() => {
        const playback = new MockedPlayback(PlaybackState.Decoding, 50, 10) as unknown as Playback;
        vi.spyOn(PlaybackManager.instance, "createPlaybackInstance").mockReturnValue(playback);

        const matrixClient = createTestClient();
        const room = new Room("!TESTROOM", matrixClient, "@alice:example.org");
        const playbackQueue = new PlaybackQueue(room, SDKContextClass.instance.roomViewStore);

        vi.spyOn(PlaybackQueue, "forRoom").mockReturnValue(playbackQueue);
        vi.spyOn(playbackQueue, "unsortedEnqueue").mockReturnValue(undefined);

        event = new MatrixEvent({
            room_id: "!room:server",
            sender: "@alice.example.org",
            type: EventType.RoomMessage,
            content: {
                "body": "audio name ",
                "msgtype": "m.audio",
                "url": "mxc://server/audio",
                "org.matrix.msc3946.voice": true,
            },
        });
    });

    it("should render", async () => {
        const mediaEventHelper = {
            sourceBlob: {
                value: {
                    arrayBuffer: () => new ArrayBuffer(8),
                },
            },
        } as unknown as MediaEventHelper;

        await act(() => render(<MVoiceMessageBody mxEvent={event} mediaEventHelper={mediaEventHelper} />));
        expect(await screen.findByTestId("recording-playback")).toBeInTheDocument();
    });

    // Lattice: the player's place is taken at once, at its size, rather than by a small spinner
    it("shows the player as it first looks while the file is downloaded", async () => {
        let download!: (blob: { arrayBuffer: () => ArrayBuffer }) => void;
        const mediaEventHelper = {
            sourceBlob: { value: new Promise((resolve) => (download = resolve)) },
        } as unknown as MediaEventHelper;
        const voice = new MatrixEvent({
            room_id: "!room:server",
            sender: "@alice.example.org",
            type: EventType.RoomMessage,
            content: {
                "body": "Voice message",
                "msgtype": "m.audio",
                "url": "mxc://server/voice",
                "info": { duration: 25000 },
                "org.matrix.msc1767.audio": { duration: 25000, waveform: [0, 512, 1024, 256] },
                "org.matrix.msc3245.voice": {},
            },
        });

        render(<MVoiceMessageBody mxEvent={voice} mediaEventHelper={mediaEventHelper} />);

        const placeholder = screen.getByTestId("recording-playback-placeholder");
        expect(placeholder).toHaveClass("mx_VoiceMessagePrimaryContainer");
        expect(screen.getByRole("timer")).toHaveTextContent("00:25");
        expect(placeholder.querySelector(".mx_PlayPauseButton")).toHaveAttribute("aria-disabled", "true");
        expect(placeholder.querySelectorAll(".mx_Waveform_bar")).toHaveLength(PLAYBACK_WAVEFORM_SAMPLES);
        expect(document.querySelector(".mx_InlineSpinner")).toBeNull();

        await act(async () => download({ arrayBuffer: () => new ArrayBuffer(8) }));
        expect(await screen.findByTestId("recording-playback")).toBeInTheDocument();
        expect(screen.queryByTestId("recording-playback-placeholder")).toBeNull();
    });
});

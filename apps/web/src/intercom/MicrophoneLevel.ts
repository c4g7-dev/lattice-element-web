/*
Copyright 2026 The InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { useEffect, useState } from "react";
import { logger } from "matrix-js-sdk/src/logger";

import { MAX_THRESHOLD_DB, MIN_THRESHOLD_DB } from "./VoiceSettings";

/** As the call's gate (its `src/voice/gate.ts`): what the threshold found by itself is made of. */
const DETECTOR_WINDOW_MS = 2.5;
const FLOOR_WINDOW_MS = 1600;
const FLOOR_BUCKET_MS = 100;
const FLOOR_BIAS_DB = 2;
const AUTO_MARGIN_DB = 14;
const AUTO_MIN_THRESHOLD_DB = -70;
const AUTO_MAX_THRESHOLD_DB = -26;
const NO_SIGNAL_DB = -110;

/** The threshold the call's gate finds by itself over a noise floor. */
export function autoThresholdDb(noiseFloorDb: number): number {
    return Math.min(AUTO_MAX_THRESHOLD_DB, Math.max(AUTO_MIN_THRESHOLD_DB, noiseFloorDb + AUTO_MARGIN_DB));
}

/** Where a level sits on the meter, -100 dB to 0 dB, in percent. */
export function meterPercent(db: number): number {
    const clamped = Math.min(MAX_THRESHOLD_DB, Math.max(MIN_THRESHOLD_DB, db));
    return ((clamped - MIN_THRESHOLD_DB) / (MAX_THRESHOLD_DB - MIN_THRESHOLD_DB)) * 100;
}

/** The level of a stretch of samples as the gate hears it: the loudest 2.5 ms of it, in dBFS. */
export function loudestWindowDb(samples: Float32Array, sampleRate: number): number {
    const window = Math.max(1, Math.round((DETECTOR_WINDOW_MS / 1000) * sampleRate));
    let loudest = 0;
    for (let start = 0; start < samples.length; start += window) {
        const end = Math.min(samples.length, start + window);
        let sum = 0;
        for (let i = start; i < end; i++) sum += samples[i] * samples[i];
        loudest = Math.max(loudest, sum / (end - start));
    }
    return loudest > 0 ? Math.max(-120, 10 * Math.log10(loudest)) : -120;
}

/**
 * The room's noise, as the gate follows it: the quietest 100 ms of the last 1.6 s, smoothed. For
 * the meter of the settings, which shows where the call's microphone would open.
 */
export class NoiseFloor {
    private bucketStart: number | undefined;
    private bucketMin = Infinity;
    private readonly buckets: number[] = [];
    private floor: number | undefined;

    /** Takes a level heard at a time (ms). */
    public push(levelDb: number, atMs: number): void {
        if (levelDb < NO_SIGNAL_DB) return;
        this.bucketStart ??= atMs;
        this.bucketMin = Math.min(this.bucketMin, levelDb);
        if (atMs - this.bucketStart < FLOOR_BUCKET_MS) return;
        this.buckets.push(this.bucketMin);
        if (this.buckets.length > FLOOR_WINDOW_MS / FLOOR_BUCKET_MS) this.buckets.shift();
        this.bucketStart = atMs;
        this.bucketMin = Infinity;
        const target = Math.min(...this.buckets) + FLOOR_BIAS_DB;
        this.floor = this.floor === undefined ? target : this.floor + (target - this.floor) * 0.35;
    }

    /** The floor, once a bucket was heard. */
    public get db(): number | undefined {
        return this.floor;
    }
}

export interface MicrophoneLevel {
    levelDb: number;
    noiseFloorDb: number | undefined;
}

const UPDATE_MS = 50;

/**
 * The level of the microphone (`deviceId`, or the default one), while `enabled`: of a capture of
 * its own, which is stopped again when the meter goes. Captured as the call captures it, without
 * automatic gain control, which would turn the device's own volume up and down.
 * @returns null while there is nothing to show (not enabled, no access, no microphone)
 */
export function useMicrophoneLevel(
    deviceId: string | null | undefined,
    enabled: boolean,
    browserNoiseSuppression: boolean,
): MicrophoneLevel | null {
    const [level, setLevel] = useState<MicrophoneLevel | null>(null);
    useEffect(() => {
        if (!enabled || typeof AudioContext === "undefined" || !navigator.mediaDevices?.getUserMedia) {
            setLevel(null);
            return;
        }
        let stopped = false;
        let stream: MediaStream | undefined;
        let context: AudioContext | undefined;
        let frame = 0;
        const floor = new NoiseFloor();
        // Through a resolved promise, so a getUserMedia that throws or gives nothing (a stubbed one, an odd
        // browser) only leaves the meter empty instead of breaking the settings
        Promise.resolve()
            .then(() =>
                navigator.mediaDevices.getUserMedia({
                    audio: {
                        ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
                        echoCancellation: true,
                        noiseSuppression: browserNoiseSuppression,
                        autoGainControl: false,
                    },
                }),
            )
            .then((captured: MediaStream | undefined) => {
                if (!captured) return;
                stream = captured;
                if (stopped) return;
                context = new AudioContext();
                const analyser = context.createAnalyser();
                analyser.fftSize = 1024;
                context.createMediaStreamSource(captured).connect(analyser);
                const samples = new Float32Array(analyser.fftSize);
                let loudest = -120;
                let shown = 0;
                const tick = (now: number): void => {
                    if (stopped || !context) return;
                    analyser.getFloatTimeDomainData(samples);
                    const db = loudestWindowDb(samples, context.sampleRate);
                    floor.push(db, now);
                    loudest = Math.max(loudest, db);
                    if (now - shown >= UPDATE_MS) {
                        setLevel({ levelDb: loudest, noiseFloorDb: floor.db });
                        loudest = -120;
                        shown = now;
                    }
                    frame = requestAnimationFrame(tick);
                };
                frame = requestAnimationFrame(tick);
            })
            .catch((e) => {
                logger.warn("The microphone could not be opened for the level meter", e);
                if (!stopped) setLevel(null);
            })
            .finally(() => {
                if (stopped) stream?.getTracks().forEach((track) => track.stop());
            });
        return () => {
            stopped = true;
            cancelAnimationFrame(frame);
            stream?.getTracks().forEach((track) => track.stop());
            void context?.close().catch(() => undefined);
            setLevel(null);
        };
    }, [deviceId, enabled, browserNoiseSuppression]);
    return level;
}

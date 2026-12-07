/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { MatrixEventEvent, type MatrixEvent } from "matrix-js-sdk/src/matrix";

import { useTypedEventEmitterState } from "../../hooks/useEventEmitter";

/** Our messages shown in the timeline that wait for their links' previews before they are sent. */
const waiting = new WeakSet<MatrixEvent>();

/**
 * Lattice: whether a message in the timeline is ours, waiting for its links' previews before it is
 * sent (see SendWithPreviews.ts). Its cards are drawn once it goes, from the previews it then
 * carries; the event's send status changes at that moment.
 */
export function isWaitingForPreviews(event: MatrixEvent): boolean {
    return waiting.has(event);
}

/** Marks our message as waiting for its previews, or no longer. */
export function setWaitingForPreviews(event: MatrixEvent, isWaiting: boolean): void {
    if (isWaiting) waiting.add(event);
    else waiting.delete(event);
}

/** {@link isWaitingForPreviews}, followed through the event's send status. */
export function useWaitingForPreviews(event: MatrixEvent): boolean {
    return useTypedEventEmitterState(event, MatrixEventEvent.Status, () => isWaitingForPreviews(event));
}

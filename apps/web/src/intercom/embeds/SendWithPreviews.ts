/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import {
    EventStatus,
    EventType,
    MatrixEvent,
    MatrixEventEvent,
    type ISendEventResponse,
    type MatrixClient,
    type Room,
} from "matrix-js-sdk/src/matrix";
import { logger as rootLogger } from "matrix-js-sdk/src/logger";
import { type MessageComposerUrlPreviewSnapshot } from "@element-hq/web-shared-components";
import { type UrlPreview } from "shared-types";

import SettingsStore from "../../settings/SettingsStore";
import { uploadFile } from "../../ContentMessages";
import { mediaFromMxc } from "../../customisations/Media";
import { isLocalRoom } from "../../utils/localRoom/isLocalRoom";
import { setWaitingForPreviews } from "./WaitingForPreviews";
import { type RoomMessageEventContent, type UnstableBundledUrlPreviewSingle } from "../../../@types/url-preview";

const logger = rootLogger.getChild("SendWithPreviews");

/** How long a message may wait for its links' previews, shown in the timeline as being sent. */
export const PREVIEW_WAIT_MS = 1500;
/** How much longer, in an encrypted room, it may wait for a preview's picture to be encrypted and uploaded. */
export const PICTURE_WAIT_MS = 1500;

/** What the composer has of a message's link previews when the message is sent. */
export interface ComposerPreviewsAtSend {
    snapshot: MessageComposerUrlPreviewSnapshot;
    /** The previews still being fetched, by link. */
    pending?: ReadonlyMap<string, Promise<UrlPreview | null>>;
}

export interface SendWithPreviewsOptions {
    client: MatrixClient;
    room: Room;
    /** The thread the message is sent in, as `client.sendMessage` takes it. */
    threadId: string | null;
    /** The message; its previews are added to it. */
    content: RoomMessageEventContent;
    previews: ComposerPreviewsAtSend;
    /** Whether the message has links, and so carries their previews, or says that it has none. */
    messageHasLinks: boolean;
    /** The usual send of {@link content}: `client.sendMessage`, by way of a local room if need be. */
    send: () => Promise<ISendEventResponse>;
    /** Files that go first, the message following them as one of its own. */
    after?: Promise<void>;
}

/** A link whose preview was not in by then: the readers' own rules decide whether they look it up (MSC4095). */
const NOT_IN_TIME = Symbol("not in time");

/**
 * Per room, when the last message held there is handed to the SDK: a message sent after it waits
 * for that, so that messages go out in the order they were written.
 */
const handoffs = new Map<string, Promise<void>>();

/**
 * Lattice: sends a message written in the composer with its links' previews (MSC4095), without
 * ever keeping it from the timeline.
 *
 * - When the previews are ready (the composer looks them up while the message is written), they
 *   are added and the message is sent at once, as upstream does.
 * - Otherwise the message shows at once in the timeline as being sent: the SDK's own local echo,
 *   of the very event that is then sent. It waits there at most {@link PREVIEW_WAIT_MS} for its
 *   previews (and in an encrypted room, at most {@link PICTURE_WAIT_MS} more for their pictures to
 *   be uploaded), and then goes, with the previews that are in. A link whose preview missed the
 *   moment goes as `matched_url` alone, which leaves it to each reader's rules: their homeserver
 *   may look it up in an unencrypted room, and nobody does in an encrypted one.
 *
 * Upstream instead waited for the pictures of an encrypted room's previews behind a stand-in of
 * the message, replaced by another echo once they were uploaded, and sent a message whose
 * previews had not loaded yet with none at all (an empty list, which tells readers not to look).
 *
 * The previews are never added later by an edit, which would mark the message as edited.
 */
export function sendWithPreviews(opts: SendWithPreviewsOptions): Promise<ISendEventResponse> {
    const { room, content, previews, messageHasLinks, send, after } = opts;
    const bundling = messageHasLinks && SettingsStore.getValue("feature_msc4095_url_preview_bundle");
    const isEncrypted = room.hasEncryptionStateEvent();

    // A thread's message carries its relation already; one that does not is left to the SDK to complete
    const relation = content["m.relates_to"];
    const sdkCompletesRelation = !!opts.threadId && !(relation && "rel_type" in relation);
    if (after || isLocalRoom(room.roomId) || sdkCompletesRelation) {
        // Sent later anyway (after its files, or once the room is made): the previews are gathered
        // meanwhile, from now on.
        const gathered = bundling ? gatherBundle(opts, isEncrypted, Date.now()) : Promise.resolve(undefined);
        const go = async (): Promise<ISendEventResponse> => {
            setBundle(content, await gathered);
            return send();
        };
        return after ? after.then(go) : go();
    }

    const ready = bundling ? bundleIfReady(previews, isEncrypted) : { bundle: undefined };
    if (ready && !handoffs.has(room.roomId)) {
        setBundle(content, ready.bundle);
        return send();
    }
    return holdThenSend(opts, bundling, isEncrypted);
}

/**
 * The bundle at once, when there is nothing to wait for: no preview still being fetched, and no
 * picture to upload. Undefined when there is.
 */
function bundleIfReady(
    previews: ComposerPreviewsAtSend,
    isEncrypted: boolean,
): { bundle: UnstableBundledUrlPreviewSingle[] | undefined } | undefined {
    const entries = previews.snapshot.entries.filter((entry) => entry.include);
    const loaded: UrlPreview[] = [];
    for (const entry of entries) {
        if (entry.status === "loading") return undefined;
        if (entry.status === "loaded") loaded.push(entry.preview);
    }
    if (isEncrypted && loaded.some((preview) => preview.image?.mxcImageFull !== undefined)) return undefined;
    return { bundle: loaded.map((preview) => bundleEntry(preview, isEncrypted)) };
}

function setBundle(content: RoomMessageEventContent, bundle: UnstableBundledUrlPreviewSingle[] | undefined): void {
    if (bundle !== undefined) content["com.beeper.linkpreviews"] = bundle;
}

/** A preview as MSC4095 bundles it, without the picture of an encrypted room (see {@link withPicture}). */
function bundleEntry(preview: UrlPreview, isEncrypted: boolean): UnstableBundledUrlPreviewSingle {
    const out: UnstableBundledUrlPreviewSingle = {
        "matched_url": preview.link,
        "og:url": preview.ogUrl,
        "og:title": preview.title,
        "og:description": preview.description,
        "og:image:width": preview.image?.width,
        "og:image:height": preview.image?.height,
        "og:image:type": preview.image?.imageType,
        "matrix:image:size": preview.image?.fileSize,
        ...preview.additionalBundleContent,
    };
    if (!isEncrypted && preview.image?.mxcImageFull !== undefined) out["og:image"] = preview.image.mxcImageFull;
    return out;
}

/**
 * The preview with its picture encrypted and uploaded again, as upstream does for an encrypted
 * room: the readers then need no server to have seen the link. Without the picture if it fails.
 */
async function withPicture(
    client: MatrixClient,
    room: Room,
    preview: UrlPreview,
    controller: AbortController,
): Promise<UnstableBundledUrlPreviewSingle> {
    const out = bundleEntry(preview, true);
    const mxc = preview.image?.mxcImageFull;
    if (mxc === undefined) return out;
    try {
        const httpUrl = mediaFromMxc(mxc).srcHttp!;
        const blob = await (await fetch(httpUrl, { signal: controller.signal })).blob();
        const { file } = await uploadFile(client, room.roomId, blob, undefined, controller);
        if (file) out["beeper:image:encryption"] = file;
    } catch (e) {
        if (!controller.signal.aborted) logger.warn("The preview's picture could not be uploaded", e);
    }
    return out;
}

function timeout(until: number): Promise<typeof NOT_IN_TIME> {
    return new Promise((resolve) => setTimeout(() => resolve(NOT_IN_TIME), Math.max(0, until - Date.now())));
}

/**
 * The previews of the message's links that are in by the deadlines, each made into its bundle
 * entry; a link whose preview is not, as `matched_url` alone. Undefined when none is in at all, so
 * that the message is sent as if it had no previews to give: the readers' rules decide.
 */
async function gatherBundle(
    { client, room, previews }: SendWithPreviewsOptions,
    isEncrypted: boolean,
    startedAt: number,
    controller = new AbortController(),
): Promise<UnstableBundledUrlPreviewSingle[] | undefined> {
    const previewDeadline = timeout(startedAt + PREVIEW_WAIT_MS);
    const pictureDeadline = timeout(startedAt + PREVIEW_WAIT_MS + PICTURE_WAIT_MS);
    const entries = previews.snapshot.entries.filter((entry) => entry.include);

    const made = await Promise.all(
        entries.map(async (entry): Promise<UnstableBundledUrlPreviewSingle | null | typeof NOT_IN_TIME> => {
            let preview: UrlPreview | null | typeof NOT_IN_TIME;
            if (entry.status === "loaded") preview = entry.preview;
            else if (entry.status === "failed") preview = null;
            else {
                const fetching = previews.pending?.get(entry.matched_url) ?? Promise.resolve(NOT_IN_TIME);
                preview = await Promise.race<UrlPreview | null | typeof NOT_IN_TIME>([fetching, previewDeadline]);
            }
            if (preview === null || preview === NOT_IN_TIME) return preview;
            if (!isEncrypted || preview.image?.mxcImageFull === undefined) return bundleEntry(preview, isEncrypted);
            const withoutPicture = bundleEntry(preview, true);
            const entryMade = await Promise.race([withPicture(client, room, preview, controller), pictureDeadline]);
            return entryMade === NOT_IN_TIME ? withoutPicture : entryMade;
        }),
    );
    // Uploads still running past their moment are of no more use
    controller.abort();

    if (made.length > 0 && made.every((entry) => entry === NOT_IN_TIME)) return undefined;
    return made.flatMap((entry, i) => {
        if (entry === null) return [];
        if (entry === NOT_IN_TIME) return [{ matched_url: entries[i].matched_url }];
        return [entry];
    });
}

/**
 * Shows the message in the timeline now, as the SDK's `sendMessage` does (a pending event, the
 * same that is then sent), but holds it back until its previews are gathered and the messages
 * sent before it in the room are on their way.
 */
function holdThenSend(
    opts: SendWithPreviewsOptions,
    bundling: boolean,
    isEncrypted: boolean,
): Promise<ISendEventResponse> {
    const { client, room, content } = opts;
    const startedAt = Date.now();
    const event = addHeldEcho(client, room, opts.threadId, content);
    if (event.status === EventStatus.NOT_SENT) {
        // As the SDK: a message behind ones that failed waits for them to be sent again
        return Promise.reject(new Error("Event blocked by other events not yet sent"));
    }
    setWaitingForPreviews(event, true);

    const controller = new AbortController();
    const onStatus = (_: MatrixEvent, status: EventStatus | null): void => {
        if (status === EventStatus.CANCELLED) controller.abort();
    };
    event.on(MatrixEventEvent.Status, onStatus);

    const before = handoffs.get(room.roomId);
    let handedOff!: () => void;
    const handoff = new Promise<void>((resolve) => (handedOff = resolve));
    handoffs.set(room.roomId, handoff);

    // Lets the next message of the room go: the SDK keeps the order from here on
    const release = (): void => {
        event.off(MatrixEventEvent.Status, onStatus);
        setWaitingForPreviews(event, false);
        handedOff();
        if (handoffs.get(room.roomId) === handoff) handoffs.delete(room.roomId);
    };
    const sendHeld = async (): Promise<ISendEventResponse> => {
        try {
            const bundle = bundling ? await gatherBundle(opts, isEncrypted, startedAt, controller) : undefined;
            await before;
            // Cancelled from the timeline meanwhile: nothing is sent
            if (event.status !== EventStatus.QUEUED) return {} as ISendEventResponse;
            setBundle(content, bundle);
            // No longer waiting: its cards are drawn from what it now carries (the status change tells the tile)
            setWaitingForPreviews(event, false);
            const sending = client.resendEvent(event, room);
            release();
            return await sending;
        } finally {
            release();
        }
    };
    return sendHeld();
}

/**
 * The local echo of a message, as `MatrixClient.sendMessage` makes it, in the "queued" state: it
 * shows as being sent, can be cancelled from the timeline, and `resendEvent` sends it as it is.
 */
function addHeldEcho(
    client: MatrixClient,
    room: Room,
    threadId: string | null,
    content: RoomMessageEventContent,
): MatrixEvent {
    const txnId = client.makeTxnId();
    const userId = client.getSafeUserId();
    const event = new MatrixEvent({
        type: EventType.RoomMessage,
        content,
        event_id: "~" + room.roomId + ":" + txnId,
        sender: userId,
        room_id: room.roomId,
        origin_server_ts: Date.now(),
    });
    const thread = threadId ? room.getThread(threadId) : undefined;
    if (thread) event.setThread(thread);
    client.reEmitter.reEmit(event, [MatrixEventEvent.Replaced, MatrixEventEvent.VisibilityChange]);
    room.reEmitter.reEmit(event, [MatrixEventEvent.BeforeRedaction]);
    // In a thread whose root is still being sent, the relation follows the root's real ID
    const targetId = event.getAssociatedId();
    if (targetId?.startsWith("~")) {
        const target = room.getPendingEvents().find((e) => e.getId() === targetId);
        target?.once(MatrixEventEvent.LocalEventIdReplaced, () => event.updateAssociatedId(target.getId()!));
    }
    event.setTxnId(txnId);
    event.setStatus(EventStatus.SENDING);
    room.addPendingEvent(event, txnId);
    if (event.status === EventStatus.SENDING) room.updatePendingEvent(event, EventStatus.QUEUED);
    return event;
}

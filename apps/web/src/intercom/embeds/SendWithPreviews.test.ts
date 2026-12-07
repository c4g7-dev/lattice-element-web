/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import {
    EventStatus,
    type ISendEventResponse,
    type MatrixClient,
    type MatrixEvent,
    PendingEventOrdering,
    Room,
} from "matrix-js-sdk/src/matrix";
import { type EncryptedFile } from "matrix-js-sdk/src/types";
import { type MessageComposerUrlPreviewSnapshot } from "@element-hq/web-shared-components";
import { type UrlPreview } from "shared-types";
import fetchMock from "@fetch-mock/vitest";
import { afterEach, beforeEach, describe, expect, it, type Mock, vi } from "vitest";
import { createTestClient } from "test-utils";

import {
    type ComposerPreviewsAtSend,
    PICTURE_WAIT_MS,
    PREVIEW_WAIT_MS,
    sendWithPreviews,
    type SendWithPreviewsOptions,
} from "./SendWithPreviews";
import { isWaitingForPreviews } from "./WaitingForPreviews";
import SettingsStore from "../../settings/SettingsStore";
import { uploadFile } from "../../ContentMessages";
import { MatrixClientPeg } from "../../MatrixClientPeg";
import { type RoomMessageEventContent } from "../../../@types/url-preview";
import { MessageComposerUrlPreviewViewModel } from "../../viewmodels/composer/MessageComposerUrlPreviewViewModel";
import { UrlPreviewApi } from "../../modules/UrlPreviewApi";

vi.mock("../../ContentMessages", () => ({ uploadFile: vi.fn() }));

const ROOM_ID = "!fair:example.org";
const LINK = "https://news.example.org/spring-fair";
const OTHER_LINK = "https://tides.example.org/today";
const IMAGE_HTTP_URL = "https://matrix.example.org/_matrix/media/v3/download/example.org/harbour";
const ENCRYPTED_FILE = {
    url: "mxc://example.org/encrypted",
    key: { kty: "oct", key_ops: ["encrypt", "decrypt"], alg: "A256CTR", k: "made-up", ext: true },
    iv: "made-up",
    hashes: { sha256: "made-up" },
    v: "v2",
} as EncryptedFile;

function preview(link = LINK, withImage = false): UrlPreview {
    return {
        link,
        showTooltipOnLink: false,
        title: "Spring fair: stalls and stage times",
        siteName: "Harbour News",
        description: "Who runs which stall",
        ...(withImage
            ? { image: { mxcImageFull: "mxc://example.org/harbour", width: 1200, height: 900, imageType: "image/png" } }
            : {}),
    } as UrlPreview;
}

type Entry = MessageComposerUrlPreviewSnapshot["entries"][number];
const loaded = (p: UrlPreview, include = true): Entry => ({
    status: "loaded",
    matched_url: p.link,
    include,
    preview: p,
});
const loading = (link: string): Entry => ({ status: "loading", matched_url: link, include: true });
const failed = (link: string): Entry => ({ status: "failed", matched_url: link, include: true });

function previewsOf(
    entries: Entry[],
    pending: Record<string, Promise<UrlPreview | null>> = {},
): ComposerPreviewsAtSend {
    return {
        snapshot: {
            entries,
            content: "",
            contentLinks: new Set(entries.map((e) => e.matched_url)),
            isModified: false,
        },
        pending: new Map(Object.entries(pending)),
    };
}

/** A promise settled by hand: a preview the homeserver is still making. */
function later<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>((r) => (resolve = r));
    return { promise, resolve };
}

describe("sendWithPreviews", () => {
    let client: MatrixClient;
    let room: Room;
    let send: Mock<() => Promise<ISendEventResponse>>;
    let resent: MatrixEvent[];

    beforeEach(() => {
        vi.useFakeTimers();
        client = createTestClient();
        vi.spyOn(MatrixClientPeg, "get").mockReturnValue(client);
        vi.spyOn(MatrixClientPeg, "safeGet").mockReturnValue(client);
        // eslint-disable-next-line no-restricted-properties
        vi.mocked(client.mxcUrlToHttp).mockReturnValue(IMAGE_HTTP_URL);
        room = new Room(ROOM_ID, client, client.getSafeUserId(), {
            pendingEventOrdering: PendingEventOrdering.Detached,
        });
        resent = [];
        // What the SDK does with a held message when it is let go: it is sent as it stands
        vi.mocked(client.resendEvent).mockImplementation(async (event) => {
            room.updatePendingEvent(event, EventStatus.SENDING);
            resent.push(event);
            return { event_id: "$sent" };
        });
        send = vi.fn().mockResolvedValue({ event_id: "$direct" });
        const original = SettingsStore.getValue;
        vi.spyOn(SettingsStore, "getValue").mockImplementation(
            (setting, ...args) => setting === "feature_msc4095_url_preview_bundle" || original(setting, ...args),
        );
        fetchMock.get(IMAGE_HTTP_URL, { body: "picture bytes" });
        vi.mocked(uploadFile).mockResolvedValue({ file: ENCRYPTED_FILE });
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.restoreAllMocks();
        vi.mocked(uploadFile).mockReset();
        fetchMock.removeRoutes();
    });

    const message = (body = `Stalls for the fair ${LINK}`): RoomMessageEventContent =>
        ({ msgtype: "m.text", body }) as RoomMessageEventContent;

    const options = (o: Partial<SendWithPreviewsOptions>): SendWithPreviewsOptions => ({
        client,
        room,
        threadId: null,
        content: message(),
        previews: previewsOf([]),
        messageHasLinks: true,
        send,
        ...o,
    });

    const pendingMessages = (): MatrixEvent[] => room.getPendingEvents();

    describe("when the previews were ready (looked up while the message was written)", () => {
        it("sends at once, with the previews, as upstream does", async () => {
            const content = message();
            const sent = sendWithPreviews(options({ content, previews: previewsOf([loaded(preview(LINK, true))]) }));

            expect(send).toHaveBeenCalledTimes(1);
            expect(await sent).toEqual({ event_id: "$direct" });
            const bundle = content["com.beeper.linkpreviews"]!;
            expect(bundle).toHaveLength(1);
            expect(bundle[0]).toMatchObject({
                "matched_url": LINK,
                "og:title": "Spring fair: stalls and stage times",
                "og:image": "mxc://example.org/harbour",
            });
            // Nothing held: the SDK's own local echo is the message
            expect(pendingMessages()).toHaveLength(0);
            expect(client.resendEvent).not.toHaveBeenCalled();
        });

        it("says the message has no previews when the user removed them or the homeserver has none", () => {
            const content = message(`${LINK} ${OTHER_LINK}`);
            void sendWithPreviews(
                options({ content, previews: previewsOf([loaded(preview(LINK), false), failed(OTHER_LINK)]) }),
            );
            expect(send).toHaveBeenCalledTimes(1);
            expect(content["com.beeper.linkpreviews"]).toEqual([]);
        });

        it("sends a message without links, or with bundling off, as it is", () => {
            const plain = message("No link here");
            void sendWithPreviews(options({ content: plain, messageHasLinks: false }));
            expect(plain).not.toHaveProperty("com.beeper.linkpreviews");

            vi.mocked(SettingsStore.getValue).mockReturnValue(false);
            const withLink = message();
            void sendWithPreviews(options({ content: withLink, previews: previewsOf([loaded(preview())]) }));
            expect(withLink).not.toHaveProperty("com.beeper.linkpreviews");
            expect(send).toHaveBeenCalledTimes(2);
        });
    });

    describe("when a preview is still being fetched", () => {
        it("shows the message in the timeline at once, before the preview is in, and sends it with the preview", async () => {
            const fetching = later<UrlPreview | null>();
            const content = message();
            const sent = sendWithPreviews(
                options({ content, previews: previewsOf([loading(LINK)], { [LINK]: fetching.promise }) }),
            );

            // At once, in the same task: the message is in the timeline as being sent
            const [echo] = pendingMessages();
            expect(echo).toBeDefined();
            expect(echo.getContent().body).toBe(`Stalls for the fair ${LINK}`);
            expect(echo.status).toBe(EventStatus.QUEUED);
            expect(echo.getId()).toMatch(/^~!fair:example.org:/);
            expect(isWaitingForPreviews(echo)).toBe(true);
            // ...but not sent yet, and not by the usual path
            expect(client.resendEvent).not.toHaveBeenCalled();
            expect(send).not.toHaveBeenCalled();

            await vi.advanceTimersByTimeAsync(700);
            expect(client.resendEvent).not.toHaveBeenCalled();
            fetching.resolve(preview());
            await vi.advanceTimersByTimeAsync(0);

            // The very event shown is the one sent, now with the preview: no stand-in, no edit
            expect(resent).toEqual([echo]);
            expect(echo.getContent()["com.beeper.linkpreviews"]).toEqual([
                expect.objectContaining({ "matched_url": LINK, "og:title": "Spring fair: stalls and stage times" }),
            ]);
            expect(echo.status).toBe(EventStatus.SENDING);
            expect(isWaitingForPreviews(echo)).toBe(false);
            expect(await sent).toEqual({ event_id: "$sent" });
            expect(send).not.toHaveBeenCalled();
        });

        it(`goes after ${PREVIEW_WAIT_MS} ms without the preview, leaving it to the readers' homeservers`, async () => {
            const content = message();
            const never = new Promise<UrlPreview | null>(() => {});
            void sendWithPreviews(options({ content, previews: previewsOf([loading(LINK)], { [LINK]: never }) }));
            const [echo] = pendingMessages();

            await vi.advanceTimersByTimeAsync(PREVIEW_WAIT_MS - 1);
            expect(client.resendEvent).not.toHaveBeenCalled();
            await vi.advanceTimersByTimeAsync(1);

            expect(resent).toEqual([echo]);
            // Not an empty list, which would tell readers that the link has no preview
            expect(echo.getContent()).not.toHaveProperty("com.beeper.linkpreviews");
        });

        it("sends the previews that are in, and the late link as matched_url alone", async () => {
            const content = message(`${LINK} ${OTHER_LINK}`);
            const never = new Promise<UrlPreview | null>(() => {});
            void sendWithPreviews(
                options({
                    content,
                    previews: previewsOf([loaded(preview()), loading(OTHER_LINK)], { [OTHER_LINK]: never }),
                }),
            );
            await vi.advanceTimersByTimeAsync(PREVIEW_WAIT_MS);

            expect(content["com.beeper.linkpreviews"]).toEqual([
                expect.objectContaining({ "matched_url": LINK, "og:title": "Spring fair: stalls and stage times" }),
                { matched_url: OTHER_LINK },
            ]);
        });

        it("is not sent when cancelled from the timeline while it waits", async () => {
            const fetching = later<UrlPreview | null>();
            const sent = sendWithPreviews(
                options({ previews: previewsOf([loading(LINK)], { [LINK]: fetching.promise }) }),
            );
            const [echo] = pendingMessages();

            room.updatePendingEvent(echo, EventStatus.CANCELLED);
            expect(pendingMessages()).toHaveLength(0);
            fetching.resolve(preview());
            await vi.advanceTimersByTimeAsync(PREVIEW_WAIT_MS);

            expect(client.resendEvent).not.toHaveBeenCalled();
            expect(await sent).toEqual({});
        });

        it("keeps the order: a message sent meanwhile shows at once too, and goes after it", async () => {
            const fetching = later<UrlPreview | null>();
            void sendWithPreviews(options({ previews: previewsOf([loading(LINK)], { [LINK]: fetching.promise }) }));
            const second = message("Sound check is at seven");
            void sendWithPreviews(options({ content: second, messageHasLinks: false }));

            // Both in the timeline at once, in order, neither sent
            expect(pendingMessages().map((e) => e.getContent().body)).toEqual([
                `Stalls for the fair ${LINK}`,
                "Sound check is at seven",
            ]);
            expect(send).not.toHaveBeenCalled();
            await vi.advanceTimersByTimeAsync(0);
            expect(client.resendEvent).not.toHaveBeenCalled();

            fetching.resolve(preview());
            await vi.advanceTimersByTimeAsync(0);
            expect(resent.map((e) => e.getContent().body)).toEqual([
                `Stalls for the fair ${LINK}`,
                "Sound check is at seven",
            ]);

            // Once both are on their way, the next message goes the usual way again
            void sendWithPreviews(options({ content: message("Thanks"), messageHasLinks: false }));
            expect(send).toHaveBeenCalledTimes(1);
        });
    });

    describe("in an encrypted room", () => {
        beforeEach(() => {
            vi.spyOn(room, "hasEncryptionStateEvent").mockReturnValue(true);
        });

        it("shows the message at once while the preview's picture is encrypted and uploaded, then sends it with it", async () => {
            const uploaded = later<{ file: EncryptedFile }>();
            vi.mocked(uploadFile).mockReturnValue(uploaded.promise);
            const content = message();
            void sendWithPreviews(options({ content, previews: previewsOf([loaded(preview(LINK, true))]) }));

            const [echo] = pendingMessages();
            expect(echo.status).toBe(EventStatus.QUEUED);
            await vi.advanceTimersByTimeAsync(200);
            expect(client.resendEvent).not.toHaveBeenCalled();
            uploaded.resolve({ file: ENCRYPTED_FILE });
            await vi.advanceTimersByTimeAsync(0);

            expect(resent).toEqual([echo]);
            const [entry] = content["com.beeper.linkpreviews"]!;
            expect(entry["beeper:image:encryption"]).toEqual(ENCRYPTED_FILE);
            // The picture's own address never goes into an encrypted room's message
            expect(entry["og:image"]).toBeUndefined();
            expect(entry["og:image:width"]).toBe(1200);
        });

        it("sends the preview without its picture when the upload takes too long", async () => {
            vi.mocked(uploadFile).mockReturnValue(new Promise(() => {}));
            const content = message();
            void sendWithPreviews(options({ content, previews: previewsOf([loaded(preview(LINK, true))]) }));

            await vi.advanceTimersByTimeAsync(PREVIEW_WAIT_MS + PICTURE_WAIT_MS);
            expect(client.resendEvent).toHaveBeenCalledTimes(1);
            const [entry] = content["com.beeper.linkpreviews"]!;
            expect(entry).toMatchObject({ "matched_url": LINK, "og:title": "Spring fair: stalls and stage times" });
            expect(entry["beeper:image:encryption"]).toBeUndefined();
            expect(entry["og:image"]).toBeUndefined();
        });

        it("sends at once when the ready previews have no picture to upload", () => {
            const content = message();
            void sendWithPreviews(options({ content, previews: previewsOf([loaded(preview())]) }));
            expect(send).toHaveBeenCalledTimes(1);
            expect(content["com.beeper.linkpreviews"]).toEqual([expect.objectContaining({ matched_url: LINK })]);
        });
    });

    it("after files, waits for them and then sends the usual way, with the previews gathered meanwhile", async () => {
        const files = later<void>();
        const fetching = later<UrlPreview | null>();
        const content = message();
        const sent = sendWithPreviews(
            options({
                content,
                previews: previewsOf([loading(LINK)], { [LINK]: fetching.promise }),
                after: files.promise,
            }),
        );
        fetching.resolve(preview());
        await vi.advanceTimersByTimeAsync(0);
        expect(send).not.toHaveBeenCalled();
        files.resolve();
        await vi.advanceTimersByTimeAsync(0);
        expect(send).toHaveBeenCalledTimes(1);
        expect(content["com.beeper.linkpreviews"]).toHaveLength(1);
        expect(await sent).toEqual({ event_id: "$direct" });
    });
});

describe("MessageComposerUrlPreviewViewModel.takeForSend", () => {
    afterEach(() => {
        vi.useRealTimers();
    });

    function composer(getUrlPreview: Mock): MessageComposerUrlPreviewViewModel {
        return new MessageComposerUrlPreviewViewModel({
            client: { getUrlPreview, mxcUrlToHttp: vi.fn() } as unknown as MatrixClient,
            visible: true,
            showTooltips: false,
            moduleUrlPreviewApi: new UrlPreviewApi(),
        });
    }

    it("looks up a link written just before sending, rather than not at all, and hands over the lookup", async () => {
        vi.useFakeTimers();
        const fetching = later<object>();
        const getUrlPreview = vi.fn().mockReturnValue(fetching.promise);
        const vm = composer(getUrlPreview);
        // Pasted and sent at once: the composer's own lookup waits for typing to stop
        vm.updateWithText({ content: `Stalls ${LINK}`, debounced: true });
        expect(getUrlPreview).not.toHaveBeenCalled();

        const { snapshot, pending } = vm.takeForSend();
        expect(snapshot.entries).toEqual([expect.objectContaining({ matched_url: LINK, status: "loading" })]);
        // Looked up now, and once: the composer's own lookup, due later, is dropped
        await vi.advanceTimersByTimeAsync(1000);
        expect(getUrlPreview).toHaveBeenCalledTimes(1);
        const lookup = pending!.get(LINK)!;
        expect(lookup).toBeInstanceOf(Promise);

        // Clearing the composer after sending does not stop it
        vm.updateWithText({ content: "", debounced: false });
        fetching.resolve({ "og:title": "Spring fair", "og:url": LINK });
        expect(await lookup).toEqual(expect.objectContaining({ link: LINK, title: "Spring fair" }));
        vm.dispose();
    });

    it("hands over a preview that is in as it is, with nothing pending", async () => {
        const getUrlPreview = vi.fn().mockResolvedValue({ "og:title": "Spring fair", "og:url": LINK });
        const vm = composer(getUrlPreview);
        vm.updateWithText({ content: `Stalls ${LINK}`, debounced: false });
        await vi.waitFor(() => expect(vm.getSnapshot().entries[0]?.status).toBe("loaded"));

        const { snapshot, pending } = vm.takeForSend();
        expect(snapshot.entries).toEqual([expect.objectContaining({ matched_url: LINK, status: "loaded" })]);
        expect(pending!.size).toBe(0);
        expect(getUrlPreview).toHaveBeenCalledTimes(1);
        vm.dispose();
    });
});

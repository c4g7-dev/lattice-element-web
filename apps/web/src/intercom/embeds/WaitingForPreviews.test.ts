/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import { act, renderHook } from "test-utils-rtl";
import { EventStatus, MatrixEvent } from "matrix-js-sdk/src/matrix";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getMockClientWithEventEmitter } from "test-utils";

import { isWaitingForPreviews, setWaitingForPreviews, useWaitingForPreviews } from "./WaitingForPreviews";
import { UrlPreviewGroupViewModel } from "../../viewmodels/message-body/UrlPreviewGroupViewModel";
import { UrlPreviewApi } from "../../modules/UrlPreviewApi";

const LINK = "https://news.example.org/spring-fair";

function ourMessage(): MatrixEvent {
    const event = new MatrixEvent({
        type: "m.room.message",
        content: { msgtype: "m.text", body: `Stalls for the fair ${LINK}` },
        event_id: "~!fair:example.org:t1",
        room_id: "!fair:example.org",
        sender: "@ada:example.org",
        origin_server_ts: 0,
    });
    event.setStatus(EventStatus.QUEUED);
    return event;
}

function linkElement(): HTMLDivElement {
    const element = document.createElement("div");
    element.innerHTML = `Stalls for the fair <a href="${LINK}">${LINK}</a>`;
    return element;
}

describe("WaitingForPreviews", () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    it("follows the message through its send status", () => {
        const event = ourMessage();
        setWaitingForPreviews(event, true);
        const { result } = renderHook(() => useWaitingForPreviews(event));
        expect(result.current).toBe(true);

        act(() => {
            setWaitingForPreviews(event, false);
            event.setStatus(EventStatus.SENDING);
        });
        expect(result.current).toBe(false);
        expect(isWaitingForPreviews(event)).toBe(false);
    });

    it("draws no card for our message while it waits, and asks no homeserver; then the cards it carries", async () => {
        const client = getMockClientWithEventEmitter({ getUrlPreview: vi.fn(), mxcUrlToHttp: vi.fn() });
        const event = ourMessage();
        const vm = new UrlPreviewGroupViewModel({
            client,
            mediaVisible: true,
            visible: true,
            onImageClicked: vi.fn(),
            showTooltips: false,
            mxEvent: event,
            urlPreviewKind: "preferbundled",
            moduleUrlPreviewApi: new UrlPreviewApi(),
        });

        setWaitingForPreviews(event, true);
        await vm.updateEventElement(linkElement());
        expect(vm.getSnapshot().previews).toEqual([]);
        expect(client.getUrlPreview).not.toHaveBeenCalled();

        // It goes with its preview: the tile looks again (TextualBodyFactory, on the status change)
        event.getContent()["com.beeper.linkpreviews"] = [
            { "matched_url": LINK, "og:title": "Spring fair: stalls and stage times", "og:url": LINK },
        ];
        setWaitingForPreviews(event, false);
        await vm.updateEventElement(linkElement());
        expect(vm.getSnapshot().previews).toEqual([
            expect.objectContaining({ link: LINK, title: "Spring fair: stalls and stage times" }),
        ]);
        expect(client.getUrlPreview).not.toHaveBeenCalled();
        vm.dispose();
    });

    it("lets the homeserver look the link up once a message went without its preview, where the rules allow", async () => {
        const client = getMockClientWithEventEmitter({
            getUrlPreview: vi.fn().mockResolvedValue({ "og:title": "From the homeserver", "og:url": LINK }),
            mxcUrlToHttp: vi.fn(),
        });
        const event = ourMessage();
        const vm = new UrlPreviewGroupViewModel({
            client,
            mediaVisible: true,
            visible: true,
            onImageClicked: vi.fn(),
            showTooltips: false,
            mxEvent: event,
            urlPreviewKind: "preferbundled",
            moduleUrlPreviewApi: new UrlPreviewApi(),
        });
        setWaitingForPreviews(event, true);
        await vm.updateEventElement(linkElement());
        setWaitingForPreviews(event, false);
        await vm.updateEventElement(linkElement());
        expect(client.getUrlPreview).toHaveBeenCalledTimes(1);
        expect(vm.getSnapshot().previews).toEqual([expect.objectContaining({ title: "From the homeserver" })]);
        vm.dispose();
    });
});

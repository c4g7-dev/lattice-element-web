/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type IPreviewUrlResponse, type MatrixClient, MatrixEvent } from "matrix-js-sdk/src/matrix";
import { type EncryptedFile } from "matrix-js-sdk/src/types";

import type { UrlPreview } from "shared-types";
import {
    imageLayout,
    latticePreviewFields,
    linkCardFromPreview,
    linkCards,
    MAX_LINK_CARDS,
    themeColour,
    videoCardFromLink,
} from "./LinkCards";
import { UrlPreviewFetcher } from "../../utils/UrlPreviewFetcher";
import { type UnstableBundledUrlPreviewSingle } from "../../../@types/url-preview";
import { type UrlPreviewApi } from "../../modules/UrlPreviewApi";
import { decryptFile } from "../../utils/DecryptFile";

vi.mock("../../utils/DecryptFile", () => ({ decryptFile: vi.fn() }));

const YOUTUBE = "https://www.youtube.com/watch?v=aB3_-xY9zQw";
const ARTICLE = "https://news.example.org/harbour-lights";

const preview = (extra: Partial<UrlPreview> = {}): UrlPreview => ({
    link: ARTICLE,
    title: "The harbour's new lights go on this weekend",
    siteName: "Harbour News",
    showTooltipOnLink: false,
    ...extra,
});

const image = (width?: number, height?: number): UrlPreview["image"] => ({
    imageThumb: "https://matrix.example.org/thumb",
    imageFull: "https://matrix.example.org/full",
    mxcImageFull: "mxc://example.org/full",
    width,
    height,
    playable: false,
});

describe("imageLayout", () => {
    it.each([
        [1200, 630, "large"],
        [400, 300, "large"],
        [478, undefined, "large"],
        [399, 200, "small"],
        [512, 512, "small"],
        [800, 700, "small"],
        [undefined, undefined, "small"],
        [96, 96, "small"],
    ] as const)("puts a %s×%s picture %s", (width, height, layout) => {
        expect(imageLayout(width, height)).toBe(layout);
    });
});

describe("themeColour", () => {
    it.each(["#e88f6a", "#fff", "#ff000080", "rgb(255, 0, 0)", "rgba(255,255,255,0.98)", " #abc "])(
        "takes %j",
        (value) => {
            expect(themeColour(value)).toBe(value.trim());
        },
    );

    it.each([undefined, 3, "", "red", "#ggg", "#12345", "url(https://evil.org/x)", "var(--x)", "rgb(1,2)"])(
        "refuses %j",
        (value) => {
            expect(themeColour(value)).toBeUndefined();
        },
    );
});

describe("latticePreviewFields", () => {
    it("keeps the fields the card reads, as strings and numbers", () => {
        expect(
            latticePreviewFields({
                "og:title": "not kept: upstream has it",
                "og:site_name": " YouTube ",
                "og:type": "video.other",
                "og:video:url": "https://www.youtube.com/embed/aB3_-xY9zQw",
                "og:image:width": 1280,
                "og:image:height": "720",
                "theme-color": "#ff0000",
                "og:video": "",
                "og:video:width": Number.NaN,
                "og:video:type": { nested: true },
            }),
        ).toEqual({
            "og:site_name": "YouTube",
            "og:video:url": "https://www.youtube.com/embed/aB3_-xY9zQw",
            "og:image:width": 1280,
            "og:image:height": "720",
            "theme-color": "#ff0000",
        });
    });

    it("has nothing for a preview without them", () => {
        expect(latticePreviewFields({ "og:title": "A title" })).toBeUndefined();
    });
});

describe("linkCardFromPreview", () => {
    it("makes an article's card: a large picture, the site's colour, and the declared shape", () => {
        const card = linkCardFromPreview(
            preview({
                description: "  The quay has its lamps back.  ",
                // Upstream keeps a size made for its own tile…
                image: image(478, 478),
                // …and Lattice the site's own
                additionalBundleContent: { "og:image:width": 1200, "og:image:height": 630, "theme-color": "#e88f6a" },
            }),
        );
        expect(card).toMatchObject({
            link: ARTICLE,
            siteName: "Harbour News",
            title: "The harbour's new lights go on this weekend",
            description: "The quay has its lamps back.",
            accentColour: "#e88f6a",
            image: { src: "https://matrix.example.org/thumb", layout: "large", aspectRatio: 1200 / 630 },
        });
        expect(card.video).toBeUndefined();
    });

    it("makes a small picture's card without a bar when the site has no plain colour", () => {
        const card = linkCardFromPreview(
            preview({ image: image(200, 200), additionalBundleContent: { "theme-color": "javascript:alert(1)" } }),
        );
        expect(card.image).toMatchObject({ layout: "small", aspectRatio: 1 });
        expect(card.accentColour).toBeUndefined();
    });

    it("keeps a very tall or very flat large picture's box within a card's shape", () => {
        expect(linkCardFromPreview(preview({ image: image(2000, 200) })).image?.aspectRatio).toBe(3);
        expect(linkCardFromPreview(preview({ image: image(1000) })).image?.aspectRatio).toBe(1.91);
    });

    it("drops a description that only repeats the title", () => {
        expect(
            linkCardFromPreview(preview({ description: "The harbour's new lights go on this weekend" })).description,
        ).toBeUndefined();
    });

    it("makes a video's card with a 16:9 thumbnail, whatever the picture's size", () => {
        const card = linkCardFromPreview(
            preview({ link: YOUTUBE, siteName: "YouTube", title: "A jam jar station", image: image(120, 90) }),
        );
        expect(card.video).toMatchObject({ provider: "youtube", providerName: "YouTube" });
        expect(card.video?.portrait).toBeUndefined();
        expect(card.image).toMatchObject({ layout: "large", aspectRatio: 16 / 9 });
    });

    it("makes a Short's card with an upright 9:16 thumbnail", () => {
        const card = linkCardFromPreview(
            preview({
                link: "https://youtube.com/shorts/aB3_-xY9zQw",
                siteName: "YouTube",
                title: "Three knots in one minute",
                // YouTube's thumbnail of a Short is 4:3, the upright picture in its middle
                image: image(480, 360),
            }),
        );
        expect(card.video).toMatchObject({ provider: "youtube", portrait: true });
        expect(card.image).toMatchObject({ layout: "large", aspectRatio: 9 / 16 });
    });

    it("leaves out a video site's description, as Discord does: the title and the video say it", () => {
        const card = linkCardFromPreview(
            preview({
                link: YOUTUBE,
                siteName: "YouTube",
                title: "A jam jar station",
                description: "Subscribe for more",
            }),
        );
        expect(card.description).toBeUndefined();
        // A page that plays a video file keeps its own
        expect(
            linkCardFromPreview(
                preview({
                    description: "The quay at dusk",
                    additionalBundleContent: { "og:video": "https://cdn.example.org/lights.mp4" },
                }),
            ).description,
        ).toBe("The quay at dusk");
    });

    it("plays a page whose og:video is a video file", () => {
        const card = linkCardFromPreview(
            preview({ additionalBundleContent: { "og:video:secure_url": "https://cdn.example.org/lights.mp4" } }),
        );
        expect(card.video).toMatchObject({ provider: "file", src: "https://cdn.example.org/lights.mp4" });
    });
});

describe("videoCardFromLink", () => {
    it("makes a card for a video link without a preview", () => {
        expect(videoCardFromLink(YOUTUBE)).toMatchObject({ link: YOUTUBE, siteName: "YouTube", title: YOUTUBE });
        expect(videoCardFromLink("https://media.example.org/clips/harbour%20at%20dusk.mp4")).toMatchObject({
            siteName: "media.example.org",
            title: "harbour at dusk.mp4",
            video: { provider: "file" },
        });
    });

    it("makes none for any other link", () => {
        expect(videoCardFromLink(ARTICLE)).toBeNull();
    });
});

describe("linkCards", () => {
    it("follows the message's links, adds video links without a preview, and stops at three", () => {
        const links = [
            YOUTUBE,
            ARTICLE,
            "https://example.org/no-preview",
            "https://vimeo.com/76979871",
            "https://youtu.be/zzzzzzzzzzz",
        ];
        const cards = linkCards([preview()], links);
        expect(cards.map((card) => card.link)).toEqual([YOUTUBE, ARTICLE, "https://vimeo.com/76979871"]);
        expect(cards).toHaveLength(MAX_LINK_CARDS);
    });

    it("puts previews of links the message does not list last", () => {
        expect(linkCards([preview({ link: "https://module.example.org/" })], [YOUTUBE]).map((c) => c.link)).toEqual([
            YOUTUBE,
            "https://module.example.org/",
        ]);
    });

    it("has none without links", () => {
        expect(linkCards([], [])).toEqual([]);
    });

    it("leaves out a card that says nothing a plain link does not, and keeps the others", () => {
        const tiktok = "https://vm.tiktok.com/ZTabc1234/";
        const cards = linkCards(
            [
                preview({ link: tiktok, siteName: "vm.tiktok.com", title: "TikTok - Make Your Day" }),
                preview({ description: "The quay has its lamps back." }),
            ],
            [tiktok, ARTICLE],
        );
        expect(cards.map((card) => card.link)).toEqual([ARTICLE]);
    });

    it("never leaves out a video's card", () => {
        const short = "https://youtube.com/shorts/aB3_-xY9zQw";
        expect(linkCards([preview({ link: short, siteName: "YouTube", title: "YouTube" })], [short])).toHaveLength(1);
        expect(linkCards([], [short])).toHaveLength(1);
    });

    it("leaves out a site's name that only repeats the title", () => {
        const [card] = linkCards(
            [
                preview({
                    link: "https://www.instagram.com/p/Cabc/",
                    siteName: "Instagram",
                    title: "Instagram",
                    image: image(1080, 720),
                }),
            ],
            ["https://www.instagram.com/p/Cabc/"],
        );
        expect(card).toMatchObject({ siteName: "", title: "Instagram" });
    });
});

/**
 * What the homeserver (Synapse) makes of what some sites give it, as it parses them (checked with
 * Synapse 1.166's own parser): the cards are made, or left out, the whole way through.
 */
describe("generic previews from the homeserver", () => {
    const client = {
        getUrlPreview: vi.fn(),
        mxcUrlToHttp: vi.fn((mxc: string) => mxc.replace("mxc://", "https://matrix.example.org/")),
    } as unknown as MatrixClient;
    const moduleApi = { getPreview: vi.fn().mockResolvedValue(null) } as unknown as UrlPreviewApi;

    const cardsFor = async (link: string, response: Record<string, unknown>): Promise<ReturnType<typeof linkCards>> => {
        vi.mocked(client.getUrlPreview).mockResolvedValueOnce(response as IPreviewUrlResponse);
        const fetched = await new UrlPreviewFetcher(client, 0, false, moduleApi).fetchPreview(link, true);
        return linkCards(fetched ? [fetched] : [], [link]);
    };

    it.each([
        // TikTok gives a robot the same page for every link, short or not
        "https://vm.tiktok.com/ZTabc1234/",
        "https://www.tiktok.com/@harbourclips/video/7300000000000000001",
    ])("shows no card for TikTok's generic page (%s): the plain link", async (link) => {
        expect(await cardsFor(link, { "og:title": "TikTok - Make Your Day", "og:description": null })).toEqual([]);
    });

    it("shows no card for Instagram's login page: its name and its logo", async () => {
        const cards = await cardsFor("https://www.instagram.com/reel/Cabc123xyz/", {
            "og:title": "Instagram",
            "og:description": null,
            "og:image": "mxc://example.org/logo",
            "og:image:type": "image/png",
            "og:image:width": 160,
            "og:image:height": 160,
        });
        expect(cards).toEqual([]);
    });

    it("shows a card for a public Instagram post", async () => {
        const cards = await cardsFor("https://www.instagram.com/p/Cabc123xyz/", {
            "og:type": "article",
            "og:site_name": "Instagram",
            "og:title": 'Harbour Walks on Instagram: "The quay at dusk"',
            "og:description": "120 likes, 4 comments - harbourwalks on December 1, 2026",
            "og:image": "mxc://example.org/post",
            "og:image:width": 1080,
            "og:image:height": 720,
        });
        expect(cards).toHaveLength(1);
        expect(cards[0]).toMatchObject({ siteName: "Instagram", image: { layout: "large" } });
    });

    it("shows a card for a normal site", async () => {
        const cards = await cardsFor(ARTICLE, {
            "og:site_name": "Harbour News",
            "og:title": "The harbour's new lights go on this weekend",
            "og:description": "After two years of work the old quay has its lamps back.",
            "og:image": "mxc://example.org/harbour",
            "og:image:width": 1200,
            "og:image:height": 630,
        });
        expect(cards[0]).toMatchObject({ siteName: "Harbour News", description: expect.stringMatching(/old quay/) });
    });

    it("shows a card for a site with only a picture, named once", async () => {
        const link = "https://photos.example.org/p/4411";
        const cards = await cardsFor(link, {
            "og:image": "mxc://example.org/photo",
            "og:image:width": 1200,
            "og:image:height": 800,
        });
        expect(cards).toHaveLength(1);
        expect(cards[0]).toMatchObject({ siteName: "", title: "photos.example.org", image: { layout: "large" } });
    });
});

/** Previews from the homeserver and from a message's bundle keep what the card needs. */
describe("previews for cards", () => {
    const client = {
        getUrlPreview: vi.fn(),
        mxcUrlToHttp: vi.fn((mxc: string) => mxc.replace("mxc://", "https://matrix.example.org/")),
    } as unknown as MatrixClient;
    const moduleApi = { getPreview: vi.fn().mockResolvedValue(null) } as unknown as UrlPreviewApi;
    const event = (body: string): MatrixEvent =>
        new MatrixEvent({
            type: "m.room.message",
            content: { msgtype: "m.text", body },
            event_id: "$event",
            room_id: "!harbour:example.org",
            sender: "@nora:example.org",
            origin_server_ts: 0,
        });

    beforeEach(() => {
        vi.mocked(client.getUrlPreview).mockClear();
        vi.mocked(decryptFile).mockClear();
        vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:decrypted");
        vi.mocked(decryptFile).mockResolvedValue(new Blob(["picture"]));
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it("keeps the homeserver's site name, video and declared picture size", async () => {
        const response: IPreviewUrlResponse = {
            "og:title": "A jam jar station",
            "og:url": YOUTUBE,
            "og:site_name": "YouTube",
            "og:type": "video.other",
            "og:video:url": "https://www.youtube.com/embed/aB3_-xY9zQw",
            "og:image": "mxc://example.org/thumb",
            "og:image:width": 1280,
            "og:image:height": 720,
            "matrix:image:size": 50000,
        };
        vi.mocked(client.getUrlPreview).mockResolvedValue(response);
        const fetcher = new UrlPreviewFetcher(client, 0, false, moduleApi);
        const fetched = await fetcher.fetchPreview(YOUTUBE, true);
        expect(fetched?.additionalBundleContent).toEqual({
            "og:site_name": "YouTube",
            "og:video:url": "https://www.youtube.com/embed/aB3_-xY9zQw",
            "og:image:width": 1280,
            "og:image:height": 720,
        });
        expect(linkCardFromPreview(fetched!)).toMatchObject({ siteName: "YouTube", video: { provider: "youtube" } });
    });

    it("reads a bundled preview with an encrypted picture, its site name and its video", async () => {
        const encrypted = {
            url: "mxc://example.org/encrypted",
            iv: "iv",
            hashes: { sha256: "sha256" },
            v: "v2",
            key: { alg: "A256CTR", ext: true, k: "k", key_ops: ["encrypt", "decrypt"], kty: "oct" },
        } as EncryptedFile;
        const bundled: UnstableBundledUrlPreviewSingle & Record<string, unknown> = {
            "matched_url": ARTICLE,
            "og:title": "The harbour's new lights go on this weekend",
            "og:description": "The quay has its lamps back.",
            "og:site_name": "Harbour News",
            "og:image:width": 1200,
            "og:image:height": 630,
            "og:image:type": "image/png",
            "og:video": "https://cdn.example.org/lights.mp4",
            "theme-color": "#e88f6a",
            "beeper:image:encryption": encrypted,
        };
        const fetcher = new UrlPreviewFetcher(client, 0, false, moduleApi);
        const parsed = await fetcher.previewFromBundle(bundled, event(`Look: ${ARTICLE}`), true, false);

        expect(decryptFile).toHaveBeenCalledWith(encrypted);
        expect(client.getUrlPreview).not.toHaveBeenCalled();
        expect(parsed?.siteName).toBe("Harbour News");
        expect(linkCardFromPreview(parsed!)).toMatchObject({
            siteName: "Harbour News",
            title: "The harbour's new lights go on this weekend",
            description: "The quay has its lamps back.",
            accentColour: "#e88f6a",
            image: { src: "blob:decrypted" },
            video: { provider: "file", src: "https://cdn.example.org/lights.mp4", providerName: "news.example.org" },
        });
    });

    it("names a bundled preview without a site name after the link's host, as upstream does", async () => {
        const fetcher = new UrlPreviewFetcher(client, 0, false, moduleApi);
        const parsed = await fetcher.previewFromBundle(
            { "matched_url": ARTICLE, "og:title": "Lights" },
            event(ARTICLE),
            true,
            false,
        );
        expect(parsed?.siteName).toBe("news.example.org");
        expect(parsed?.additionalBundleContent).toBeUndefined();
    });
});

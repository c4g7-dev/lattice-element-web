/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { afterEach, describe, expect, it, vi } from "vitest";

import { forgetBundledPicture, loadBundledPicture, pictureOf, readBundledPicture } from "./BundledPicture";

const V20 = "1.12.36-intercom.20";
const RAW = "https://raw.githubusercontent.com/c4g7-dev/InterCom";
const notes = (url: string, alt = "The member list with roles"): string =>
    `![${alt}](${url})\n\n<sub>Made up.</sub>\n\n### Highlights\n\n- New · **Roles.** Colours.`;

describe("pictureOf", () => {
    const bundled = { version: V20, file: "roles.png" };

    it("is the bundled picture where the release's first picture names it, with its alt text", () => {
        expect(pictureOf({ version: V20, body: notes(`${RAW}/v${V20}/docs/images/roles.png`) }, bundled)).toEqual({
            src: "intercom/whats-new/roles.png",
            alt: "The member list with roles",
        });
        // The first picture counts, wherever the notes link to it from
        const table = `| A | B |\n| --- | --- |\n| ![Left](${RAW}/main/docs/images/roles.png) | ![Right](${RAW}/main/docs/images/b.png) |`;
        expect(pictureOf({ version: V20, body: table }, bundled)).toEqual({
            src: "intercom/whats-new/roles.png",
            alt: "Left",
        });
    });

    it("is none where the app was not built with it", () => {
        const body = notes(`${RAW}/v${V20}/docs/images/roles.png`);
        // A build without the changelog beside it
        expect(pictureOf({ version: V20, body }, undefined)).toBeUndefined();
        // Another release's: one that was skipped, or an update that is offered
        expect(pictureOf({ version: "1.12.36-intercom.21", body }, bundled)).toBeUndefined();
        // Nor the same revision under the other label: the picture is that of the version the app was built as
        expect(pictureOf({ version: "1.12.36-lattice.20", body }, bundled)).toBeUndefined();
        // Another file than the one the notes name first
        expect(
            pictureOf({ version: V20, body: notes(`${RAW}/v${V20}/docs/images/other.png`) }, bundled),
        ).toBeUndefined();
        // A picture from elsewhere is never loaded, not even under the same name
        expect(pictureOf({ version: V20, body: notes("https://example.org/roles.png") }, bundled)).toBeUndefined();
        // Notes without a picture
        expect(pictureOf({ version: V20, body: "- **Roles.** Colours." }, bundled)).toBeUndefined();
    });
});

describe("readBundledPicture", () => {
    it("takes the note as the build writes it, and nothing else", () => {
        expect(readBundledPicture({ version: V20, file: "roles.png" })).toEqual({ version: V20, file: "roles.png" });
        // The label of the versions from 1.12.36-lattice.21 on
        expect(readBundledPicture({ version: "1.12.36-lattice.21", file: "roles.png" })).toEqual({
            version: "1.12.36-lattice.21",
            file: "roles.png",
        });
        for (const note of [
            undefined,
            null,
            "roles.png",
            {},
            { version: V20 },
            { version: "20", file: "roles.png" },
            { version: "1.12.36-element.21", file: "roles.png" },
            { version: V20, file: "../config.json" },
            { version: V20, file: "sub/roles.png" },
            { version: V20, file: "roles.svg" },
            { version: V20, file: 7 },
        ]) {
            expect(readBundledPicture(note)).toBeUndefined();
        }
    });
});

describe("loadBundledPicture", () => {
    afterEach(() => forgetBundledPicture());

    it("reads the note once, beside the web app", async () => {
        const fetchNote = vi.fn(async () => Response.json({ version: V20, file: "roles.png" }));
        expect(await loadBundledPicture(fetchNote)).toEqual({ version: V20, file: "roles.png" });
        expect(await loadBundledPicture(fetchNote)).toEqual({ version: V20, file: "roles.png" });
        expect(fetchNote).toHaveBeenCalledTimes(1);
        expect(fetchNote).toHaveBeenCalledWith("intercom/whats-new/picture.json");
    });

    it.each([
        ["is not there", async () => new Response("Not found", { status: 404 })],
        ["is not JSON", async () => new Response("<html>")],
        ["cannot be read", async () => Promise.reject(new Error("no such file"))],
    ])("gives none where the note %s", async (_why, fetchNote) => {
        expect(await loadBundledPicture(fetchNote)).toBeUndefined();
    });
});

/*
Copyright 2026 The InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { afterEach, describe, expect, it } from "vitest";

import { forgetLoadedImages, loadedImage, rememberLoadedImage } from "./LoadedImages";

describe("LoadedImages", () => {
    afterEach(() => forgetLoadedImages());

    it("knows a picture once it was loaded, with its size", () => {
        expect(loadedImage("https://example.org/a.png")).toBeUndefined();
        rememberLoadedImage("https://example.org/a.png", { naturalWidth: 640, naturalHeight: 480 });
        expect(loadedImage("https://example.org/a.png")).toEqual({ naturalWidth: 640, naturalHeight: 480 });
        expect(loadedImage("https://example.org/b.png")).toBeUndefined();
    });

    it("knows nothing of no URL", () => {
        rememberLoadedImage(null, { naturalWidth: 1, naturalHeight: 1 });
        expect(loadedImage(null)).toBeUndefined();
        expect(loadedImage(undefined)).toBeUndefined();
    });

    it("forgets the pictures shown longest ago first", () => {
        for (let i = 0; i < 2000; i++)
            rememberLoadedImage(`https://example.org/${i}.png`, { naturalWidth: i, naturalHeight: i });
        // Shown again: the most recent now
        rememberLoadedImage("https://example.org/0.png", { naturalWidth: 0, naturalHeight: 0 });
        rememberLoadedImage("https://example.org/new.png", { naturalWidth: 1, naturalHeight: 1 });
        expect(loadedImage("https://example.org/0.png")).toBeDefined();
        expect(loadedImage("https://example.org/1.png")).toBeUndefined();
        expect(loadedImage("https://example.org/new.png")).toBeDefined();
    });
});

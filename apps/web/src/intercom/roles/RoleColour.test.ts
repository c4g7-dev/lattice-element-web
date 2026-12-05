/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { describe, expect, it } from "vitest";

import {
    contrastRatio,
    DARK_THEME_BACKGROUND,
    LIGHT_THEME_BACKGROUND,
    MIN_ROLE_CONTRAST,
    readableColour,
    relativeLuminance,
    ROLE_PALETTE,
    roleColourForThemes,
} from "./RoleColour";

/** HSL lightness of a colour, 0 to 1. */
function lightness(hex: string): number {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
    return (Math.max(r, g, b) + Math.min(r, g, b)) / 2;
}

describe("contrastRatio", () => {
    it("is 21 for black on white and 1 for a colour on itself", () => {
        expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 5);
        expect(contrastRatio("#6875f5", "#6875f5")).toBe(1);
    });

    it("is the same either way round", () => {
        expect(contrastRatio("#e5484d", DARK_THEME_BACKGROUND)).toBe(contrastRatio(DARK_THEME_BACKGROUND, "#e5484d"));
    });

    it("follows WCAG's luminance", () => {
        expect(relativeLuminance("#ffffff")).toBeCloseTo(1, 5);
        expect(relativeLuminance("#000000")).toBe(0);
        // A mid grey: 0x77 is 0.1845 linear
        expect(relativeLuminance("#777777")).toBeCloseTo(0.1845, 3);
    });
});

describe("readableColour", () => {
    it("leaves a colour that already has 3:1, in lower case", () => {
        expect(readableColour("#E5484D", DARK_THEME_BACKGROUND, true)).toBe("#e5484d");
        expect(readableColour("#e5484d", LIGHT_THEME_BACKGROUND, false)).toBe("#e5484d");
    });

    it.each(["#202024", "#1a237e", "#4a0000", "#000000", "#3a2f6b"])(
        "lightens %s on the dark theme until it has 3:1",
        (colour) => {
            const shown = readableColour(colour, DARK_THEME_BACKGROUND, true);
            expect(contrastRatio(shown, DARK_THEME_BACKGROUND)).toBeGreaterThanOrEqual(MIN_ROLE_CONTRAST);
            expect(lightness(shown)).toBeGreaterThan(lightness(colour));
        },
    );

    it.each(["#fff59d", "#a5d6a7", "#ffffff", "#f0f0a0", "#7fdbff"])(
        "darkens %s on the light theme until it has 3:1",
        (colour) => {
            const shown = readableColour(colour, LIGHT_THEME_BACKGROUND, false);
            expect(contrastRatio(shown, LIGHT_THEME_BACKGROUND)).toBeGreaterThanOrEqual(MIN_ROLE_CONTRAST);
            expect(lightness(shown)).toBeLessThan(lightness(colour));
        },
    );

    it.each(["#1a237e", "#3a2f6b", "#4a0000"])(
        "stops at the first step of 2 percent lightness that is enough for %s",
        (colour) => {
            const shown = readableColour(colour, DARK_THEME_BACKGROUND, true);
            const contrast = contrastRatio(shown, DARK_THEME_BACKGROUND);
            // A step of 2 % lightness moves the contrast this close to 3:1 by a little
            expect(contrast).toBeGreaterThanOrEqual(MIN_ROLE_CONTRAST);
            expect(contrast).toBeLessThan(MIN_ROLE_CONTRAST + 0.4);
        },
    );

    it("keeps the hue", () => {
        const shown = readableColour("#4a0000", DARK_THEME_BACKGROUND, true);
        const [r, g, b] = [1, 3, 5].map((i) => parseInt(shown.slice(i, i + 2), 16));
        expect(r).toBeGreaterThan(g);
        expect(g).toBe(b);
    });
});

describe("the palette", () => {
    it("has twelve colours", () => {
        expect(ROLE_PALETTE).toHaveLength(12);
        expect(new Set(ROLE_PALETTE).size).toBe(12);
    });

    it.each(ROLE_PALETTE)("%s is readable on both themes without a change", (colour) => {
        expect(contrastRatio(colour, DARK_THEME_BACKGROUND)).toBeGreaterThanOrEqual(MIN_ROLE_CONTRAST);
        expect(contrastRatio(colour, LIGHT_THEME_BACKGROUND)).toBeGreaterThanOrEqual(MIN_ROLE_CONTRAST);
        expect(roleColourForThemes(colour)).toEqual({ dark: colour, light: colour });
    });
});

describe("roleColourForThemes", () => {
    it("gives the same object for the same colour, whatever its case", () => {
        expect(roleColourForThemes("#3A2F6B")).toBe(roleColourForThemes("#3a2f6b"));
    });

    it("gives a shade per theme where the colour is too dark for one of them", () => {
        const colour = roleColourForThemes("#3a2f6b");
        expect(colour.light).toBe("#3a2f6b");
        expect(colour.dark).not.toBe("#3a2f6b");
        expect(contrastRatio(colour.dark, DARK_THEME_BACKGROUND)).toBeGreaterThanOrEqual(MIN_ROLE_CONTRAST);
    });
});

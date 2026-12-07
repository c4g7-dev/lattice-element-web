/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { type RoleColour } from "@element-hq/web-shared-components";

/** The contrast a role's colour is given at least against the theme's background. */
export const MIN_ROLE_CONTRAST = 3;
/** How far each step moves the lightness, in HSL, while a colour is made readable. */
const LIGHTNESS_STEP = 0.02;

/**
 * The background a role's colour is read against in a dark theme: the timeline of Lattice Dark as it
 * was up to .22, a shade lighter than the chat of either dark theme now (Midnight #070708, Dark
 * #0a0a0c), so that a colour readable on it is readable on both.
 */
export const DARK_THEME_BACKGROUND = "#0e0e11";
/** The background a role's colour is read against in a light theme. */
export const LIGHT_THEME_BACKGROUND = "#ffffff";

/**
 * The twelve colours offered for a role. Each has a contrast of 3:1 or more against both
 * backgrounds above, so none of them is changed on screen.
 */
export const ROLE_PALETTE: readonly string[] = [
    "#e5484d", // red
    "#e0662c", // orange
    "#b7791f", // amber
    "#2d9d66", // green
    "#119c8c", // teal
    "#0797b9", // cyan
    "#3b8af5", // blue
    "#6875f5", // Lattice's accent
    "#8e4ec6", // purple
    "#c44fc8", // magenta
    "#e93d82", // pink
    "#868e96", // grey
];

type Rgb = [number, number, number];

function hexToRgb(hex: string): Rgb {
    const value = parseInt(hex.slice(1), 16);
    return [(value >> 16) & 0xff, (value >> 8) & 0xff, value & 0xff];
}

function rgbToHex([r, g, b]: Rgb): string {
    return "#" + [r, g, b].map((c) => Math.round(c).toString(16).padStart(2, "0")).join("");
}

/** The relative luminance of a colour, as WCAG defines it. */
export function relativeLuminance(hex: string): number {
    const [r, g, b] = hexToRgb(hex).map((c) => {
        const s = c / 255;
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** The contrast ratio of two colours, from 1 to 21, as WCAG defines it. */
export function contrastRatio(a: string, b: string): number {
    const la = relativeLuminance(a);
    const lb = relativeLuminance(b);
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** Hue in degrees, saturation and lightness from 0 to 1. */
function rgbToHsl([r, g, b]: Rgb): [number, number, number] {
    const [rs, gs, bs] = [r / 255, g / 255, b / 255];
    const max = Math.max(rs, gs, bs);
    const min = Math.min(rs, gs, bs);
    const l = (max + min) / 2;
    if (max === min) return [0, 0, l];
    const d = max - min;
    const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    let h: number;
    if (max === rs) h = (gs - bs) / d + (gs < bs ? 6 : 0);
    else if (max === gs) h = (bs - rs) / d + 2;
    else h = (rs - gs) / d + 4;
    return [h * 60, s, l];
}

function hslToRgb(h: number, s: number, l: number): Rgb {
    const c = (1 - Math.abs(2 * l - 1)) * s;
    const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
    const m = l - c / 2;
    let rgb: [number, number, number];
    if (h < 60) rgb = [c, x, 0];
    else if (h < 120) rgb = [x, c, 0];
    else if (h < 180) rgb = [0, c, x];
    else if (h < 240) rgb = [0, x, c];
    else if (h < 300) rgb = [x, 0, c];
    else rgb = [c, 0, x];
    return rgb.map((v) => (v + m) * 255) as Rgb;
}

/**
 * A role's colour as it is drawn on `background`: the colour itself where its contrast is 3:1 or
 * more, otherwise the colour made lighter (on a dark background) or darker (on a light one) in
 * steps of 2 % of HSL lightness until it is. The colour stored in the role never changes.
 */
export function readableColour(colour: string, background: string, darkBackground: boolean): string {
    const start = colour.toLowerCase();
    if (contrastRatio(start, background) >= MIN_ROLE_CONTRAST) return start;
    const [h, s, l0] = rgbToHsl(hexToRgb(start));
    let l = l0;
    let candidate = start;
    while (contrastRatio(candidate, background) < MIN_ROLE_CONTRAST) {
        l = darkBackground ? Math.min(1, l + LIGHTNESS_STEP) : Math.max(0, l - LIGHTNESS_STEP);
        candidate = rgbToHex(hslToRgb(h, s, l));
        // White and black are as far as it goes; both stand out from any background of a theme
        if (l === 0 || l === 1) break;
    }
    return candidate;
}

const forThemes = new Map<string, RoleColour>();

/**
 * A role's colour as drawn in the dark and in the light themes. The same colour gives the same
 * object, so a view that is handed it again does not draw again.
 */
export function roleColourForThemes(colour: string): RoleColour {
    const hex = colour.toLowerCase();
    let pair = forThemes.get(hex);
    if (!pair) {
        pair = {
            dark: readableColour(hex, DARK_THEME_BACKGROUND, true),
            light: readableColour(hex, LIGHT_THEME_BACKGROUND, false),
        };
        forThemes.set(hex, pair);
    }
    return pair;
}

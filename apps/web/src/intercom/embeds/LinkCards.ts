/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import type { UrlPreview } from "shared-types";
import { type PlayableVideo, playableVideo } from "./VideoLinks";
import { isGenericCard, repeatsTitle } from "./GenericCards";

/**
 * Lattice's link cards, Discord-like: the site's name, the title as a link, the description, and a
 * picture, large under the text or small on the right. A card for a video gets a play button. A
 * card that says nothing a plain link does not (see `GenericCards.ts`) is left out.
 */

/** At most this many cards under a message. */
export const MAX_LINK_CARDS = 3;

/** A picture at least this wide (in pixels, as the site declares it)… */
export const LARGE_IMAGE_MIN_WIDTH = 400;
/** …and at least this much wider than tall spans the card; any other is a small thumbnail. */
export const LARGE_IMAGE_MIN_RATIO = 1.25;

/** The shape a large picture without a declared height gets: that of most sites' `og:image`. */
const DEFAULT_LARGE_RATIO = 1.91;
/** A large picture is kept between these shapes, so a very tall or very flat one stays a card. */
const MIN_LARGE_RATIO = LARGE_IMAGE_MIN_RATIO;
const MAX_LARGE_RATIO = 3;
/** A video's frame… */
const VIDEO_RATIO = 16 / 9;
/** …and an upright one's (YouTube's Shorts). */
const PORTRAIT_VIDEO_RATIO = 9 / 16;

/**
 * The fields of a preview that Lattice reads besides upstream's: the site's name, whether and where
 * there is a video, the picture's declared size and the site's colour. They are kept with each
 * preview (`additionalBundleContent`), so they go into the previews a message is sent with, and
 * read from the previews a message came with.
 */
export const LATTICE_PREVIEW_KEYS = [
    "og:site_name",
    "og:video",
    "og:video:url",
    "og:video:secure_url",
    "og:video:type",
    "og:video:width",
    "og:video:height",
    "og:image:width",
    "og:image:height",
    "theme-color",
] as const;

/**
 * Picks Lattice's fields out of a preview from the homeserver, or out of a preview that came with
 * a message, keeping only strings and numbers.
 *
 * @returns undefined when there are none
 */
export function latticePreviewFields(source: object): Record<string, string | number> | undefined {
    const fields: Record<string, string | number> = {};
    for (const key of LATTICE_PREVIEW_KEYS) {
        const value = (source as Record<string, unknown>)[key];
        if ((typeof value === "string" && value.trim()) || (typeof value === "number" && Number.isFinite(value))) {
            fields[key] = typeof value === "string" ? value.trim() : value;
        }
    }
    return Object.keys(fields).length ? fields : undefined;
}

/**
 * The site's name from a preview that came with a message (`og:site_name`), which upstream does not
 * read: it names the card after the link's host instead.
 */
export function bundledSiteName(source: object): string | undefined {
    const name = (source as Record<string, unknown>)["og:site_name"];
    return typeof name === "string" && name.trim() ? name.trim() : undefined;
}

/**
 * The site's colour (`theme-color`), for a bar on the card's left as Discord draws it, if it is a
 * plain colour: `#rgb`, `#rgba`, `#rrggbb`, `#rrggbbaa`, `rgb(…)` or `rgba(…)`. Anything else
 * could make the card load something.
 */
export function themeColour(value: unknown): string | undefined {
    if (typeof value !== "string") return undefined;
    const colour = value.trim();
    if (/^#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(colour)) return colour;
    if (/^rgba?\(\s*\d{1,3}\s*(?:,\s*\d{1,3}\s*){2}(?:,\s*(?:0|1|0?\.\d+)\s*)?\)$/i.test(colour)) return colour;
    return undefined;
}

/** Where a card's picture goes. */
export type LinkCardImageLayout = "large" | "small";

/**
 * Where a picture goes: large under the text when it is wide (at least
 * {@link LARGE_IMAGE_MIN_WIDTH} pixels, and {@link LARGE_IMAGE_MIN_RATIO} times wider than tall),
 * otherwise small on the right. A picture without a declared width is small: it may be an icon.
 */
export function imageLayout(width: number | undefined, height: number | undefined): LinkCardImageLayout {
    if (!width || width < LARGE_IMAGE_MIN_WIDTH) return "small";
    if (height && width / height < LARGE_IMAGE_MIN_RATIO) return "small";
    return "large";
}

/** A card under a message. */
export interface LinkCard {
    /** The link it is for, which also tells cards apart */
    link: string;
    /** The site's name, or the link's host; empty when it would only repeat the title */
    siteName: string;
    title: string;
    description?: string;
    /** The bar on the left, in the site's colour; absent for none (the site has no colour) */
    accentColour?: string;
    image?: {
        src: string;
        alt: string;
        layout: LinkCardImageLayout;
        /** Width over height of the box the picture is shown in, known before it is loaded */
        aspectRatio: number;
    };
    /** What the play button plays */
    video?: PlayableVideo;
    /** The preview it was made from; absent for a video link without one */
    preview?: UrlPreview;
}

function numberField(fields: Record<string, string | number> | undefined, key: string): number | undefined {
    const value = fields?.[key];
    const number = typeof value === "number" ? value : typeof value === "string" ? Number.parseInt(value, 10) : NaN;
    return Number.isFinite(number) && number > 0 ? number : undefined;
}

/** The card for a preview. */
export function linkCardFromPreview(preview: UrlPreview): LinkCard {
    const fields = latticePreviewFields(preview.additionalBundleContent ?? {});
    const video =
        playableVideo(
            preview.link,
            fields?.["og:video:secure_url"] ?? fields?.["og:video:url"] ?? fields?.["og:video"],
        ) ?? undefined;

    let image: LinkCard["image"];
    if (preview.image) {
        // The size the site declares; upstream keeps a size made to fit its own tile
        const width = numberField(fields, "og:image:width") ?? preview.image.width;
        const height = numberField(fields, "og:image:height") ?? preview.image.height;
        const layout = video ? "large" : imageLayout(width, height);
        let aspectRatio = 1;
        if (video) aspectRatio = video.portrait ? PORTRAIT_VIDEO_RATIO : VIDEO_RATIO;
        else if (layout === "large") {
            const ratio = width && height ? width / height : DEFAULT_LARGE_RATIO;
            aspectRatio = Math.min(Math.max(ratio, MIN_LARGE_RATIO), MAX_LARGE_RATIO);
        }
        image = { src: preview.image.imageThumb, alt: preview.image.alt ?? preview.title, layout, aspectRatio };
    }

    // A video site's card is its title and its video, as Discord's: the video's description is long, and says little
    const description = video?.frame ? undefined : preview.description?.trim();
    return {
        link: preview.link,
        siteName: preview.siteName,
        title: preview.title,
        description: description && description !== preview.title ? description : undefined,
        accentColour: themeColour(fields?.["theme-color"]),
        image,
        video,
        preview,
    };
}

/**
 * The card for a link to a video that has no preview: an encrypted message sent without one, or a
 * video file, which the homeserver does not preview. Nothing is loaded for it until play is pressed.
 */
export function videoCardFromLink(link: string): LinkCard | null {
    const video = playableVideo(link);
    if (!video) return null;
    let title = link;
    if (video.provider === "file") {
        const path = new URL(link).pathname;
        title = decodeURIComponentSafe(path.slice(path.lastIndexOf("/") + 1)) || link;
    }
    return { link, siteName: video.providerName, title, video };
}

function decodeURIComponentSafe(value: string): string {
    try {
        return decodeURIComponent(value);
    } catch {
        return value;
    }
}

/**
 * The cards under a message: one per link with a preview, and one per link to a video without one,
 * in the order of the links, at most {@link MAX_LINK_CARDS}. A preview that says nothing a plain
 * link does not (TikTok's "TikTok - Make Your Day", see `GenericCards.ts`) gets no card, and a
 * site's name that only repeats the title is left out.
 *
 * @param previews - the previews of the message's links
 * @param links - the message's links, in order
 */
export function linkCards(previews: readonly UrlPreview[], links: readonly string[]): LinkCard[] {
    const byLink = new Map(previews.map((preview) => [preview.link, preview]));
    const cards: LinkCard[] = [];
    const add = (card: LinkCard | null): void => {
        if (!card || isGenericCard(card)) return;
        cards.push(repeatsTitle(card.siteName, card.title) ? { ...card, siteName: "" } : card);
    };
    for (const link of links) {
        const preview = byLink.get(link);
        byLink.delete(link);
        add(preview ? linkCardFromPreview(preview) : videoCardFromLink(link));
    }
    // Previews for links the message does not show as such (from a module, say) go last
    for (const preview of byLink.values()) add(linkCardFromPreview(preview));
    return cards.slice(0, MAX_LINK_CARDS);
}

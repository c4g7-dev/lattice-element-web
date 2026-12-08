/*
 * Copyright 2026 InterCom contributors
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import React, { type JSX } from "react";
import { fn } from "storybook/test";

import type { Meta, StoryObj } from "@storybook/react-vite";
import {
    LinkCardsView,
    type LinkCardsViewActions,
    type LinkCardsViewCard,
    type LinkCardsViewSnapshot,
} from "./LinkCardsView";
import { useMockedViewModel } from "../../core/viewmodel";

/** Made-up pictures, drawn here: a harbour at dusk (wide) and a weather station (square). */
export const WIDE_PICTURE =
    "data:image/svg+xml;utf8," +
    encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 630">
<defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#27306f"/><stop offset="1" stop-color="#e88f6a"/></linearGradient></defs>
<rect width="1200" height="630" fill="url(#s)"/><circle cx="820" cy="380" r="90" fill="#ffcf73"/>
<path d="M0 420 q150 -40 300 0 t300 0 t300 0 t300 0 V630 H0Z" fill="#2f3573"/>
<path d="M0 500 q150 -40 300 0 t300 0 t300 0 t300 0 V630 H0Z" fill="#1d2149"/>
</svg>`);

export const SQUARE_PICTURE =
    "data:image/svg+xml;utf8," +
    encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 160">
<rect width="160" height="160" fill="#d9f2e6"/><rect x="74" y="50" width="12" height="90" fill="#4c4c55"/>
<circle cx="80" cy="44" r="22" fill="#4f5bd5"/><path d="M40 140 h80" stroke="#4c4c55" stroke-width="8"/>
</svg>`);

export const VIDEO_THUMBNAIL =
    "data:image/svg+xml;utf8," +
    encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1280 720">
<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#12142e"/><stop offset="1" stop-color="#4650a8"/></linearGradient></defs>
<rect width="1280" height="720" fill="url(#g)"/><rect x="420" y="250" width="440" height="260" rx="24" fill="#7c88f7"/>
<rect x="600" y="140" width="80" height="110" fill="#b0b7fb"/><circle cx="640" cy="120" r="50" fill="#ffcf73"/>
</svg>`);

/** A made-up upright thumbnail, as YouTube makes a Short's: the upright picture in the middle of a 4:3 one. */
export const SHORT_THUMBNAIL =
    "data:image/svg+xml;utf8," +
    encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 480 360">
<rect width="480" height="360" fill="#000"/>
<defs><linearGradient id="u" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1d2149"/><stop offset="1" stop-color="#7c88f7"/></linearGradient></defs>
<rect x="139" y="0" width="202" height="360" fill="url(#u)"/><circle cx="240" cy="120" r="34" fill="#ffcf73"/>
<path d="M139 300 q50 -40 101 0 t101 0 V360 H139Z" fill="#12142e"/>
</svg>`);

export const ARTICLE: LinkCardsViewCard = {
    link: "https://news.example.org/harbour-lights",
    siteName: "Harbour News",
    title: "The harbour's new lights go on this weekend",
    description:
        "After two years of work the old quay has its lamps back, and the town has planned a walk along the water to see them come on.",
    image: { src: WIDE_PICTURE, alt: "The harbour at dusk", layout: "large", aspectRatio: 1200 / 630 },
};

/** A page whose site names its own colour (`theme-color`). */
export const COLOURED: LinkCardsViewCard = {
    ...ARTICLE,
    link: "https://news.example.org/harbour-walk",
    title: "A walk along the quay, from the lighthouse to the fish market",
    accentColour: "#e88f6a",
};

export const SMALL: LinkCardsViewCard = {
    link: "https://wiki.example.org/Weather_station",
    siteName: "wiki.example.org",
    title: "Weather station",
    description: "A weather station measures the air's temperature, pressure, humidity and wind, often at home.",
    image: { src: SQUARE_PICTURE, alt: "", layout: "small", aspectRatio: 1 },
};

export const VIDEO: LinkCardsViewCard = {
    link: "https://www.youtube.com/watch?v=aB3_-xY9zQw",
    siteName: "YouTube",
    title: "Building a weather station from a jam jar",
    image: { src: VIDEO_THUMBNAIL, alt: "", layout: "large", aspectRatio: 16 / 9 },
    video: { providerName: "YouTube", state: "idle" },
};

export const SHORT: LinkCardsViewCard = {
    link: "https://youtube.com/shorts/aB3_-xY9zQw",
    siteName: "YouTube",
    title: "Three knots every sailor should know, in one minute",
    image: { src: SHORT_THUMBNAIL, alt: "", layout: "large", aspectRatio: 9 / 16 },
    video: { providerName: "YouTube", state: "idle", portrait: true },
};

type Props = LinkCardsViewSnapshot & LinkCardsViewActions;

const Wrapper = ({
    onPlay,
    onFullScreen,
    onPopOut,
    onBringBack,
    onImageClick,
    onHide,
    ...snapshot
}: Props): JSX.Element => {
    const vm = useMockedViewModel(snapshot, { onPlay, onFullScreen, onPopOut, onBringBack, onImageClick, onHide });
    return (
        <div style={{ width: 520, padding: 16, background: "var(--cpd-color-bg-canvas-default)" }}>
            <LinkCardsView
                vm={vm}
                renderPlayer={() => (
                    <div
                        style={{ width: "100%", height: "100%", display: "grid", placeItems: "center", color: "#fff" }}
                    >
                        Player
                    </div>
                )}
            />
        </div>
    );
};

const meta = {
    title: "InterCom/LinkCardsView",
    component: Wrapper,
    tags: ["autodocs"],
    args: {
        cards: [ARTICLE],
        canHide: false,
        onPlay: fn(),
        onFullScreen: fn(),
        onPopOut: fn(),
        onBringBack: fn(),
        onImageClick: fn(),
        onHide: fn(),
    },
} satisfies Meta<typeof Wrapper>;

export default meta;
type Story = StoryObj<typeof meta>;

/** An article with a large picture: no bar, a hairline round the card. */
export const Article: Story = {};

/** A page whose site names its own colour: a bar on the left in that colour. */
export const SiteColour: Story = { args: { cards: [COLOURED] } };

/** A page with a small picture on the right. */
export const SmallPicture: Story = { args: { cards: [SMALL] } };

/** A video, not playing: its thumbnail and one play button. */
export const Video: Story = { args: { cards: [VIDEO] } };

/** A YouTube Short, not playing: an upright frame. */
export const Short: Story = { args: { cards: [SHORT] } };

/** A Short playing in its card. */
export const ShortPlayingHere: Story = {
    args: { cards: [{ ...SHORT, video: { providerName: "YouTube", state: "here", portrait: true } }] },
};

/** A video playing in its card. */
export const VideoPlayingHere: Story = {
    args: { cards: [{ ...VIDEO, video: { providerName: "YouTube", state: "here" } }] },
};

/** A video playing in the mini player: its thumbnail dimmed, with Bring back. */
export const VideoPlayingElsewhere: Story = {
    args: { cards: [{ ...VIDEO, video: { providerName: "YouTube", state: "elsewhere" } }] },
};

/** A video that stopped part of the way in: it goes on from there. */
export const VideoStoppedPartWay: Story = {
    args: {
        cards: [
            { ...VIDEO, video: { providerName: "YouTube", state: "idle", resume: { time: "4:12", progress: 0.38 } } },
        ],
    },
};

/** A card with only text, under one's own message. */
export const TextOnlyOwnMessage: Story = {
    args: {
        cards: [{ link: "https://example.org/", siteName: "example.org", title: "Example Domain" }],
        canHide: true,
    },
};

/** Three cards under one message. */
export const Several: Story = { args: { cards: [VIDEO, ARTICLE, SMALL] } };

/*
 * Copyright 2026 InterCom contributors
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import { render, screen, within } from "@test-utils";
import { composeStories } from "@storybook/react-vite";
import React from "react";
import userEvent from "@testing-library/user-event";
import { userEvent as browserUserEvent } from "vitest/browser";
import { describe, it, expect, vi } from "vitest";

import * as stories from "./LinkCardsView.stories";
import {
    LinkCardsView,
    VideoPlaceholderView,
    type LinkCardsViewActions,
    type LinkCardsViewSnapshot,
} from "./LinkCardsView";
import { MockViewModel } from "../../core/viewmodel/MockViewModel";

const {
    Article,
    SiteColour,
    SmallPicture,
    Short,
    VideoPlayingElsewhere,
    VideoStoppedPartWay,
    TextOnlyOwnMessage,
    Several,
} = composeStories(stories);

class TestViewModel extends MockViewModel<LinkCardsViewSnapshot> implements LinkCardsViewActions {
    public onPlay = vi.fn();
    public onFullScreen = vi.fn();
    public onPopOut = vi.fn();
    public onBringBack = vi.fn();
    public onImageClick = vi.fn();
    public onHide = vi.fn();
}

describe("LinkCardsView", () => {
    it("shows an article's site, title as a link, description and large picture, without a bar", () => {
        render(<Article />);
        const card = screen.getByRole("article", { name: stories.ARTICLE.title });
        expect(within(card).getByText("Harbour News")).toBeInTheDocument();
        const link = within(card).getByRole("link", { name: stories.ARTICLE.title });
        expect(link).toHaveAttribute("href", stories.ARTICLE.link);
        expect(link).toHaveAttribute("target", "_blank");
        expect(link).toHaveAttribute("rel", "noreferrer noopener");
        expect(within(card).getByText(/two years of work/)).toBeInTheDocument();
        const picture = within(card).getByRole("button", { name: "View image" });
        expect(within(picture).getByAltText("The harbour at dusk")).toBeInTheDocument();
        // The box has its shape before the picture arrives
        expect(picture).toHaveStyle({ aspectRatio: String(1200 / 630) });
        // No bar: the site names no colour of its own
        expect(card.className).not.toMatch(/withAccent/);
        expect(card.style.getPropertyValue("--link-card-accent")).toBe("");
        expect(within(card).queryByRole("button", { name: "Hide previews" })).toBeNull();
        expect(card).toMatchSnapshot();
    });

    it("draws a bar in the site's own colour, when it names one", () => {
        render(<SiteColour />);
        const card = screen.getByRole("article", { name: stories.COLOURED.title });
        expect(card.className).toMatch(/withAccent/);
        expect(card.style.getPropertyValue("--link-card-accent")).toBe("#e88f6a");
    });

    it("puts a small picture beside the text", () => {
        render(<SmallPicture />);
        const card = screen.getByRole("article", { name: "Weather station" });
        expect(card.className).toMatch(/withThumbnail/);
        expect(card.className).not.toMatch(/withAccent/);
        expect(card.querySelector("img")?.closest("button")?.className).toMatch(/thumbnail/);
    });

    it("leaves out the site's name when there is none", () => {
        const vm = new TestViewModel({ cards: [{ ...stories.SMALL, siteName: "" }], canHide: false });
        render(<LinkCardsView vm={vm} />);
        const card = screen.getByRole("article", { name: "Weather station" });
        expect(card.querySelector("[class*=siteName]")).toBeNull();
    });

    it("opens a picture with its card's link", async () => {
        const vm = new TestViewModel({ cards: [stories.SMALL], canHide: false });
        render(<LinkCardsView vm={vm} />);
        await userEvent.click(screen.getByRole("button", { name: "View image" }));
        expect(vm.onImageClick).toHaveBeenCalledWith(stories.SMALL.link);
    });

    it("shows a video's thumbnail with one play button and nothing else, and plays it on request", async () => {
        const vm = new TestViewModel({ cards: [stories.VIDEO], canHide: false });
        const renderPlayer = vi.fn();
        render(<LinkCardsView vm={vm} renderPlayer={renderPlayer} />);
        const card = screen.getByRole("article", { name: stories.VIDEO.title });
        const box = card.querySelector<HTMLElement>("[data-state=idle]")!;
        expect(box).toHaveStyle({ aspectRatio: String(16 / 9) });
        // Nothing over the thumbnail but the play button: the site's name is above it, in the card,
        // and the pop-out and full screen buttons are in the card's corner, not on the box
        expect(within(box).getAllByRole("button")).toHaveLength(1);
        expect(within(box).queryByText("YouTube")).toBeNull();
        // Nothing is loaded from the video's site before play is pressed
        expect(renderPlayer).not.toHaveBeenCalled();
        await userEvent.click(within(card).getByRole("button", { name: `Play ${stories.VIDEO.title}` }));
        expect(vm.onPlay).toHaveBeenCalledWith(stories.VIDEO.link);
        expect(renderPlayer).not.toHaveBeenCalled();
    });

    it("gives a Short an upright 9:16 frame, not a wide one", () => {
        render(<Short />);
        const card = screen.getByRole("article", { name: stories.SHORT.title });
        const box = card.querySelector<HTMLElement>("[data-state=idle]")!;
        expect(box.className).toMatch(/portrait/);
        expect(box).toHaveStyle({ aspectRatio: String(9 / 16) });
        expect(within(card).getByRole("button", { name: `Play ${stories.SHORT.title}` })).toBeInTheDocument();
    });

    it("makes a Short's frame as high as 70% of the window, at most 560 px, and the card hug it", () => {
        render(<Short />);
        const card = screen.getByRole("article", { name: stories.SHORT.title });
        const box = card.querySelector<HTMLElement>("[data-state=idle]")!.getBoundingClientRect();
        // The tests' window is 720 px high
        expect(box.height).toBeCloseTo(Math.min(560, 0.7 * window.innerHeight), 0);
        expect(box.width).toBeCloseTo((box.height * 9) / 16, 0);
        // No empty space beside the frame: the card is the frame, its padding and its border wide,
        // however long the title, which wraps in it
        const style = getComputedStyle(card);
        const sides = ["paddingLeft", "paddingRight", "borderLeftWidth", "borderRightWidth"] as const;
        const edges = sides.reduce((sum, side) => sum + parseFloat(style[side]), 0);
        expect(card.getBoundingClientRect().width).toBeCloseTo(box.width + edges, 0);
        const title = within(card).getByRole("link", { name: stories.SHORT.title }).getBoundingClientRect();
        expect(title.width).toBeLessThanOrEqual(box.width);
        expect(card.className).not.toMatch(/wide/);
    });

    it("gives a wide video's card the whole width, as a large picture's", () => {
        const vm = new TestViewModel({ cards: [stories.VIDEO, stories.ARTICLE, stories.SMALL], canHide: false });
        render(<LinkCardsView vm={vm} />);
        const [video, article, small] = screen.getAllByRole("article");
        expect(video.className).toMatch(/wide/);
        expect(article.className).toMatch(/wide/);
        expect(small.className).not.toMatch(/wide/);
    });

    it.each([
        ["a video", stories.VIDEO],
        ["a Short", stories.SHORT],
    ])("has a full screen button in the card's corner for %s, shown while it is pointed at", async (_, card) => {
        const vm = new TestViewModel({ cards: [card], canHide: false });
        render(<LinkCardsView vm={vm} />);
        const article = screen.getByRole("article", { name: card.title });
        const button = within(article).getByRole("button", { name: "Full screen" });
        // Not on the video's box, which the player covers while it plays; shown with the pop-out button
        expect(article.querySelector("[data-state]")!.contains(button)).toBe(false);
        expect(getComputedStyle(button.parentElement!).opacity).toBe("0");
        // The real pointer, for the style sheet's :hover
        await browserUserEvent.hover(article);
        expect(getComputedStyle(button.parentElement!).opacity).toBe("1");
        await userEvent.click(button);
        expect(vm.onFullScreen).toHaveBeenCalledWith(card.link);
        expect(vm.onPlay).not.toHaveBeenCalled();
    });

    it("has a full screen button while the video plays, too, and none on a card without a video", () => {
        const vm = new TestViewModel({
            cards: [{ ...stories.VIDEO, video: { providerName: "YouTube", state: "here" } }, stories.ARTICLE],
            canHide: false,
        });
        render(<LinkCardsView vm={vm} />);
        expect(screen.getAllByRole("button", { name: "Full screen" })).toHaveLength(1);
    });

    it.each([
        ["not playing", "idle"],
        ["playing in the card", "here"],
    ] as const)(
        "has a pop-out button beside full screen while the video is %s, shown while the card is pointed at",
        async (_, state) => {
            const card = { ...stories.VIDEO, video: { providerName: "YouTube", state } };
            const vm = new TestViewModel({ cards: [card], canHide: false });
            render(<LinkCardsView vm={vm} />);
            const article = screen.getByRole("article", { name: card.title });
            const popOut = within(article).getByRole("button", { name: "Pop out" });
            const fullScreen = within(article).getByRole("button", { name: "Full screen" });
            // In the corner with full screen, the same size, not on the video's box
            expect(popOut.parentElement).toBe(fullScreen.parentElement);
            expect(article.querySelector("[data-state]")!.contains(popOut)).toBe(false);
            expect(popOut.getBoundingClientRect().width).toBe(fullScreen.getBoundingClientRect().width);
            expect(getComputedStyle(popOut.parentElement!).opacity).toBe("0");
            await browserUserEvent.hover(article);
            expect(getComputedStyle(popOut.parentElement!).opacity).toBe("1");
            await userEvent.click(popOut);
            expect(vm.onPopOut).toHaveBeenCalledWith(card.link);
            expect(vm.onPlay).not.toHaveBeenCalled();
        },
    );

    it("has its pop-out and full screen buttons shown while one of them has the focus", async () => {
        const vm = new TestViewModel({ cards: [stories.VIDEO], canHide: false });
        render(<LinkCardsView vm={vm} />);
        const popOut = screen.getByRole("button", { name: "Pop out" });
        popOut.focus();
        expect(getComputedStyle(popOut.parentElement!).opacity).toBe("1");
    });

    it("shows the player in the card while the video plays here", () => {
        const vm = new TestViewModel({
            cards: [{ ...stories.VIDEO, video: { providerName: "YouTube", state: "here" } }],
            canHide: false,
        });
        render(<LinkCardsView vm={vm} renderPlayer={(link) => <div data-testid="player">{link}</div>} />);
        expect(screen.getByTestId("player")).toHaveTextContent(stories.VIDEO.link);
        expect(screen.queryByRole("button", { name: /^Play/ })).toBeNull();
        expect(screen.queryByText("Playing in the mini player")).toBeNull();
    });

    it("says where the video is while it plays in the mini player, and brings it back on request", async () => {
        render(<VideoPlayingElsewhere />);
        expect(screen.getByText("Playing in the mini player")).toBeInTheDocument();
        expect(screen.queryByRole("button", { name: /^Play/ })).toBeNull();

        const card = { ...stories.VIDEO, video: { providerName: "YouTube", state: "elsewhere" as const } };
        const vm = new TestViewModel({ cards: [card], canHide: false });
        render(<LinkCardsView vm={vm} renderPlayer={() => <div data-testid="anchor" />} />);
        const article = screen.getAllByRole("article", { name: card.title }).at(-1)!;
        // One player for a video: the card has no play button, nor a pop-out button, while it is in the mini player
        expect(within(article).queryByRole("button", { name: "Pop out" })).toBeNull();
        // The thumbnail is still there, dimmed, and the card's place for the player too (it tells where the card is)
        expect(article.querySelector("img")).not.toBeNull();
        expect(getComputedStyle(article.querySelector("img")!).opacity).toBe("0.35");
        expect(within(article).getByTestId("anchor")).toBeInTheDocument();
        await userEvent.click(within(article).getByRole("button", { name: "Bring back" }));
        expect(vm.onBringBack).toHaveBeenCalledWith(card.link);
    });

    it("shows where a video stopped, and plays it from there", async () => {
        render(<VideoStoppedPartWay />);
        const article = screen.getByRole("article", { name: stories.VIDEO.title });
        expect(within(article).getByText("4:12")).toBeInTheDocument();
        const bar = article.querySelector<HTMLElement>("[aria-hidden] > span")!;
        expect(bar.style.width).toBe("38%");
        expect(within(article).getByRole("button", { name: `Play ${stories.VIDEO.title} from 4:12` })).toBeVisible();
    });

    it("lets the cards of one's own message be hidden", async () => {
        render(<TextOnlyOwnMessage />);
        expect(screen.getByRole("article", { name: "Example Domain" }).querySelector("img")).toBeNull();
        const vm = new TestViewModel({ cards: [stories.ARTICLE], canHide: true });
        render(<LinkCardsView vm={vm} />);
        await userEvent.click(screen.getAllByRole("button", { name: "Hide previews" }).at(-1)!);
        expect(vm.onHide).toHaveBeenCalled();
    });

    it("shows the cards in order", () => {
        render(<Several />);
        expect(screen.getAllByRole("article").map((card) => card.getAttribute("aria-label"))).toEqual([
            stories.VIDEO.title,
            stories.ARTICLE.title,
            stories.SMALL.title,
        ]);
    });

    it("shows nothing without cards", () => {
        const { container } = render(<LinkCardsView vm={new TestViewModel({ cards: [], canHide: true })} />);
        expect(container).toBeEmptyDOMElement();
    });
});

describe("VideoPlaceholderView", () => {
    it("holds the player while the video plays here", () => {
        render(
            <VideoPlaceholderView state="here" style={{ aspectRatio: "4 / 3" }}>
                <div data-testid="player" />
            </VideoPlaceholderView>,
        );
        expect(screen.getByTestId("player")).toBeInTheDocument();
        expect(screen.queryByText("Playing in the mini player")).toBeNull();
    });

    it("says where the video is while it plays in the mini player, over its poster, and brings it back", async () => {
        const onBringBack = vi.fn();
        const { container } = render(
            <VideoPlaceholderView state="elsewhere" poster={stories.VIDEO_THUMBNAIL} onBringBack={onBringBack} />,
        );
        expect(screen.getByText("Playing in the mini player")).toBeInTheDocument();
        expect(container.querySelector("img")).toHaveAttribute("src", stories.VIDEO_THUMBNAIL);
        await userEvent.click(screen.getByRole("button", { name: "Bring back" }));
        expect(onBringBack).toHaveBeenCalled();
    });
});

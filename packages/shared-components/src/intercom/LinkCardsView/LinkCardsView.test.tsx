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
import { describe, it, expect, vi } from "vitest";

import * as stories from "./LinkCardsView.stories";
import {
    LinkCardsView,
    VideoPlaceholderView,
    type LinkCardsViewActions,
    type LinkCardsViewSnapshot,
} from "./LinkCardsView";
import { MockViewModel } from "../../core/viewmodel/MockViewModel";

const { Article, SiteColour, SmallPicture, Short, VideoPlayingElsewhere, TextOnlyOwnMessage, Several } =
    composeStories(stories);

class TestViewModel extends MockViewModel<LinkCardsViewSnapshot> implements LinkCardsViewActions {
    public onPlay = vi.fn();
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
        // Nothing over the thumbnail but the play button: the site's name is above it, in the card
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

    it("says where the video is while it plays in the mini player", () => {
        render(<VideoPlayingElsewhere />);
        expect(screen.getByText("Playing in the mini player")).toBeInTheDocument();
        expect(screen.queryByRole("button", { name: /^Play/ })).toBeNull();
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

    it("says where the video is while it plays in the mini player", () => {
        render(<VideoPlaceholderView state="elsewhere" />);
        expect(screen.getByText("Playing in the mini player")).toBeInTheDocument();
    });
});

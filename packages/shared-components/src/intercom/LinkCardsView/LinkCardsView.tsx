/*
 * Copyright 2026 InterCom contributors
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import React, { type CSSProperties, type JSX, type ReactNode } from "react";
import classNames from "classnames";
import { IconButton } from "@vector-im/compound-web";
import PlaySolidIcon from "@vector-im/compound-design-tokens/assets/web/icons/play-solid";
import CloseIcon from "@vector-im/compound-design-tokens/assets/web/icons/close";
import FullScreenIcon from "@vector-im/compound-design-tokens/assets/web/icons/full-screen";

import styles from "./LinkCardsView.module.css";
import { type ViewModel, useViewModel } from "../../core/viewmodel";
import { useI18n } from "../../core/i18n/i18nContext";

/**
 * Where a card's video is:
 * - `idle`: not playing; the thumbnail with a play button;
 * - `here`: playing in the card;
 * - `elsewhere`: playing in the mini player, out of the card.
 */
export type LinkCardVideoState = "idle" | "here" | "elsewhere";

/** A card under a message. */
export interface LinkCardsViewCard {
    /** The link the card is for; it also tells the cards apart */
    link: string;
    /** The site's name, or the link's host, small above the title; empty for none */
    siteName: string;
    /** The title, as a link */
    title: string;
    description?: string;
    /** A bar on the left in the site's colour, as Discord draws it; absent for none */
    accentColour?: string;
    image?: {
        src: string;
        alt: string;
        /** Large under the text, or a small thumbnail on the right */
        layout: "large" | "small";
        /** Width over height of the large picture's box, so the card keeps its height while it loads */
        aspectRatio: number;
    };
    /** Set when the card plays a video */
    video?: {
        /** "YouTube", "Vimeo", or the host of a video file */
        providerName: string;
        state: LinkCardVideoState;
        /** An upright video (YouTube's Shorts): a 9:16 frame of a set height rather than 16:9 across the card */
        portrait?: boolean;
    };
}

export interface LinkCardsViewSnapshot {
    cards: LinkCardsViewCard[];
    /** Whether the cards can be hidden: under the user's own message */
    canHide: boolean;
}

export interface LinkCardsViewActions {
    /** The play button of the card for this link */
    onPlay: (link: string) => void;
    /**
     * The full screen button of the card for this link: its video, played if it is not playing
     * yet, over the whole screen
     */
    onFullScreen: (link: string) => void;
    /** The picture of the card for this link, to see it whole */
    onImageClick: (link: string) => void;
    /** Hides the message's cards */
    onHide: () => void;
}

export type LinkCardsViewModel = ViewModel<LinkCardsViewSnapshot, LinkCardsViewActions>;

export interface LinkCardsViewProps {
    vm: LinkCardsViewModel;
    /**
     * What goes in the box of a video that is not idle: the place where the app shows its player.
     * It fills the box, over the thumbnail.
     */
    renderPlayer?: (link: string) => ReactNode;
    className?: string;
}

/** The ratio of a video's box, and of an upright one's. */
const VIDEO_RATIO = 16 / 9;
const PORTRAIT_VIDEO_RATIO = 9 / 16;

interface CardProps {
    card: LinkCardsViewCard;
    canHide: boolean;
    vm: LinkCardsViewModel;
    renderPlayer?: (link: string) => ReactNode;
}

function VideoBox({ card, vm, renderPlayer }: Omit<CardProps, "canHide">): JSX.Element {
    const { translate: _t } = useI18n();
    const video = card.video!;
    return (
        <div
            className={classNames(styles.media, styles.video, { [styles.portrait]: video.portrait })}
            style={{ aspectRatio: String(video.portrait ? PORTRAIT_VIDEO_RATIO : VIDEO_RATIO) }}
            data-state={video.state}
        >
            {card.image && <img className={styles.mediaImage} src={card.image.src} alt="" draggable={false} />}
            {/* Before it plays: the thumbnail and one play button, nothing of the site's own player */}
            {video.state === "idle" ? (
                <button
                    type="button"
                    className={styles.play}
                    aria-label={_t("intercom|embeds|play", { title: card.title })}
                    onClick={() => vm.onPlay(card.link)}
                >
                    <PlaySolidIcon width={28} height={28} />
                </button>
            ) : (
                <>
                    {video.state === "elsewhere" && (
                        <span className={styles.elsewhere}>{_t("intercom|embeds|playing_elsewhere")}</span>
                    )}
                    <div className={styles.player}>{renderPlayer?.(card.link)}</div>
                </>
            )}
        </div>
    );
}

function LinkCard({ card, canHide, vm, renderPlayer }: CardProps): JSX.Element {
    const { translate: _t } = useI18n();
    const style = card.accentColour ? ({ "--link-card-accent": card.accentColour } as CSSProperties) : undefined;
    const image = card.video ? undefined : card.image;

    return (
        <article
            className={classNames(styles.card, {
                [styles.withThumbnail]: image?.layout === "small",
                [styles.withAccent]: !!card.accentColour,
                // A large picture or a wide video takes the card's whole width; an upright video's
                // card is as wide as its frame
                [styles.wide]: image?.layout === "large" || (!!card.video && !card.video.portrait),
                [styles.withVideo]: !!card.video,
                [styles.upright]: !!card.video?.portrait,
            })}
            style={style}
            aria-label={card.title}
        >
            <div className={styles.text}>
                {card.siteName && <span className={styles.siteName}>{card.siteName}</span>}
                <a className={styles.title} href={card.link} target="_blank" rel="noreferrer noopener">
                    {card.title}
                </a>
                {card.description && <p className={styles.description}>{card.description}</p>}
            </div>
            {image?.layout === "small" && (
                <button
                    type="button"
                    className={styles.thumbnail}
                    aria-label={_t("timeline|url_preview|view_image")}
                    onClick={() => vm.onImageClick(card.link)}
                >
                    <img src={image.src} alt={image.alt || card.title} draggable={false} />
                </button>
            )}
            {image?.layout === "large" && (
                <button
                    type="button"
                    className={styles.media}
                    style={{ aspectRatio: String(image.aspectRatio) }}
                    aria-label={_t("timeline|url_preview|view_image")}
                    onClick={() => vm.onImageClick(card.link)}
                >
                    <img
                        className={styles.mediaImage}
                        src={image.src}
                        alt={image.alt || card.title}
                        draggable={false}
                    />
                </button>
            )}
            {card.video && <VideoBox card={card} vm={vm} renderPlayer={renderPlayer} />}
            {/* In the card's corner, not on the video's box: the player is drawn over the box while it plays */}
            {card.video && (
                <IconButton
                    className={styles.fullScreen}
                    size="28px"
                    tooltip={_t("intercom|embeds|full_screen")}
                    aria-label={_t("intercom|embeds|full_screen")}
                    onClick={() => vm.onFullScreen(card.link)}
                >
                    <FullScreenIcon />
                </IconButton>
            )}
            {canHide && (
                <IconButton
                    className={styles.hide}
                    size="24px"
                    tooltip={_t("intercom|embeds|hide")}
                    aria-label={_t("intercom|embeds|hide")}
                    onClick={vm.onHide}
                >
                    <CloseIcon />
                </IconButton>
            )}
        </article>
    );
}

/**
 * The cards under a message, Discord-like: a surface a step above the chat with a hairline round
 * it (and a bar on the left only in a site's own colour), the site's name, the title as a link,
 * the description, and a picture, large under the text or a thumbnail on the right. A video's card
 * has one play button over its thumbnail, and the app's player takes the thumbnail's place while it
 * plays there; an upright video (a Short) has an upright frame.
 */
export function LinkCardsView({ vm, renderPlayer, className }: Readonly<LinkCardsViewProps>): JSX.Element | null {
    const { cards, canHide } = useViewModel(vm);
    if (cards.length === 0) return null;
    return (
        <div className={classNames(className, styles.cards)}>
            {cards.map((card) => (
                <LinkCard key={card.link} card={card} canHide={canHide} vm={vm} renderPlayer={renderPlayer} />
            ))}
        </div>
    );
}

export interface VideoPlaceholderViewProps {
    /** Whether the video plays here or in the mini player */
    state: Exclude<LinkCardVideoState, "idle">;
    /** The box's size, as the video's own body would have it */
    style?: CSSProperties;
    /** The place where the app shows its player */
    children?: ReactNode;
    className?: string;
}

/**
 * The box of an uploaded video while it plays in the app's player: the player itself while it is
 * here, "Playing in the mini player" while it is there.
 */
export function VideoPlaceholderView({
    state,
    style,
    children,
    className,
}: Readonly<VideoPlaceholderViewProps>): JSX.Element {
    const { translate: _t } = useI18n();
    return (
        <div
            className={classNames(className, styles.media, styles.video, styles.placeholder)}
            style={style}
            data-state={state}
        >
            {state === "elsewhere" && (
                <span className={styles.elsewhere}>{_t("intercom|embeds|playing_elsewhere")}</span>
            )}
            <div className={styles.player}>{children}</div>
        </div>
    );
}

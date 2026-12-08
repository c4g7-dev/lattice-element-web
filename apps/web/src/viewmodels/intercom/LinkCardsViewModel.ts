/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { type MatrixEvent } from "matrix-js-sdk/src/matrix";
import {
    BaseViewModel,
    formatSeconds,
    type LinkCardVideoResume,
    type LinkCardVideoState,
    type LinkCardsViewActions,
    type LinkCardsViewCard,
    type LinkCardsViewSnapshot,
} from "@element-hq/web-shared-components";
import { type UrlPreview } from "shared-types";

import { type LinkCard, linkCards } from "../../intercom/embeds/LinkCards";
import {
    MiniPlayerStore,
    type MiniPlayerState,
    type MiniPlayerVideo,
    type ResumePoint,
    videoKey,
} from "../../intercom/embeds/MiniPlayerStore";

/** What the cards need of upstream's previews of the message: the previews, and their links. */
export interface LinkPreviewSource {
    subscribe: (listener: () => void) => () => void;
    getSnapshot: () => { previews: UrlPreview[] };
    /** The links of the message that previews are for, in order */
    readonly previewLinks: readonly string[];
    /** Whether the user hid this message's previews */
    readonly isPreviewHiddenByUser: boolean;
    onHideClick: () => Promise<void>;
    onImageClick: (preview: UrlPreview) => void;
}

export interface LinkCardsViewModelProps {
    /** Upstream's previews of the message (`UrlPreviewGroupViewModel`) */
    previews: LinkPreviewSource;
    mxEvent: MatrixEvent;
    /** Whether previews are shown in this room, as the user's settings have it */
    visible: boolean;
    /** Whether the user may hide the cards: under their own message */
    canHide: boolean;
    store?: MiniPlayerStore;
}

/** A moment of a video as a card shows it: "4:12", "1:02:03". */
export function formatPlayTime(seconds: number): string {
    return formatSeconds(Math.floor(seconds), { hoursMinLength: 1, minutesMinLength: 1 });
}

/** Where a video stopped, as its card shows it. */
function resumeOf(point: ResumePoint): LinkCardVideoResume {
    const resume: LinkCardVideoResume = { time: formatPlayTime(point.time) };
    if (point.duration) resume.progress = Math.min(1, point.time / point.duration);
    return resume;
}

/**
 * The cards under a message: upstream's previews of its links made into Lattice's cards, a card
 * for each link to a video that has none, whether each video plays, here or in the mini player,
 * and where it stopped if it did.
 */
export class LinkCardsViewModel
    extends BaseViewModel<LinkCardsViewSnapshot, LinkCardsViewModelProps>
    implements LinkCardsViewActions
{
    private cards: LinkCard[] = [];

    public constructor(props: LinkCardsViewModelProps) {
        super(props, { cards: [], canHide: props.canHide });
        this.disposables.track(props.previews.subscribe(this.update));
        this.disposables.track(this.store.subscribe(this.update));
        this.update();
    }

    private get store(): MiniPlayerStore {
        return this.props.store ?? MiniPlayerStore.instance;
    }

    private get eventId(): string {
        return this.props.mxEvent.getId() ?? "";
    }

    private videoState(card: LinkCard, player: MiniPlayerState): LinkCardVideoState {
        if (player.video?.key !== videoKey(this.eventId, card.link)) return "idle";
        return player.place === "card" ? "here" : "elsewhere";
    }

    private readonly update = (): void => {
        const { previews } = this.props;
        this.cards =
            this.props.visible && !previews.isPreviewHiddenByUser
                ? linkCards(previews.getSnapshot().previews, previews.previewLinks)
                : [];
        const player = this.store.getSnapshot();
        const cards = this.cards.map((card): LinkCardsViewCard => {
            const point = card.video && this.store.resumePoint(videoKey(this.eventId, card.link));
            return {
                link: card.link,
                siteName: card.siteName,
                title: card.title,
                description: card.description,
                accentColour: card.accentColour,
                image: card.image,
                video: card.video && {
                    providerName: card.video.providerName,
                    state: this.videoState(card, player),
                    ...(card.video.portrait && { portrait: true }),
                    ...(point && { resume: resumeOf(point) }),
                },
            };
        });
        this.snapshot.merge({ cards, canHide: this.props.canHide && cards.length > 0 });
    };

    /** Whether previews are shown in this room, as the user's settings have it. */
    public setVisible(visible: boolean): void {
        if (visible === this.props.visible) return;
        this.props = { ...this.props, visible };
        this.update();
    }

    /** The video of the card for this link, as the mini player plays it; null for a card without one. */
    private videoOf(link: string): MiniPlayerVideo | null {
        const card = this.cards.find((c) => c.link === link);
        const roomId = this.props.mxEvent.getRoomId();
        if (!card?.video || !roomId) return null;
        return {
            key: videoKey(this.eventId, link),
            roomId,
            eventId: this.eventId,
            title: card.title,
            providerName: card.video.providerName,
            src: card.video.src,
            frame: card.video.frame,
            ...(card.video.portrait && { portrait: true }),
        };
    }

    public onPlay = (link: string): void => {
        const video = this.videoOf(link);
        if (video) this.store.play(video);
    };

    public onFullScreen = (link: string): void => {
        const video = this.videoOf(link);
        if (video) this.store.playFullScreen(video);
    };

    public onPopOut = (link: string): void => {
        const video = this.videoOf(link);
        if (video) this.store.popOut(video);
    };

    public onBringBack = (link: string): void => {
        if (this.store.isPlaying(videoKey(this.eventId, link))) this.store.bringBack();
    };

    public onImageClick = (link: string): void => {
        const preview = this.cards.find((c) => c.link === link)?.preview;
        if (preview) this.props.previews.onImageClick(preview);
    };

    public onHide = (): void => {
        void this.props.previews.onHideClick().then(this.update);
    };
}

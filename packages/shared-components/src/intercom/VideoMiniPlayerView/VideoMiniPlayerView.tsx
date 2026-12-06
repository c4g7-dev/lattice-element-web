/*
 * Copyright 2026 InterCom contributors
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import React, { type JSX, type MouseEvent, type ReactNode } from "react";
import { IconButton } from "@vector-im/compound-web";
import PlaySolidIcon from "@vector-im/compound-design-tokens/assets/web/icons/play-solid";
import PauseSolidIcon from "@vector-im/compound-design-tokens/assets/web/icons/pause-solid";
import PopInIcon from "@vector-im/compound-design-tokens/assets/web/icons/pop-in";
import FullScreenIcon from "@vector-im/compound-design-tokens/assets/web/icons/full-screen";
import CloseIcon from "@vector-im/compound-design-tokens/assets/web/icons/close";

import styles from "./VideoMiniPlayerView.module.css";
import { type ViewModel, useViewModel } from "../../core/viewmodel";
import { useI18n } from "../../core/i18n/i18nContext";

export interface VideoMiniPlayerViewSnapshot {
    /** The video's title: its card's, or the uploaded file's name */
    title: string;
    /** "YouTube", "Vimeo", a file's host; empty for an uploaded video */
    providerName: string;
    /**
     * Whether the app's own player is paused. Absent for a video site's player, which has its own
     * play button.
     */
    paused?: boolean;
}

export interface VideoMiniPlayerViewActions {
    /** Plays or pauses the app's own player */
    onTogglePaused: () => void;
    /** Opens the chat and scrolls to the video's message */
    onBackToMessage: () => void;
    onFullScreen: () => void;
    onClose: () => void;
}

export type VideoMiniPlayerViewModel = ViewModel<VideoMiniPlayerViewSnapshot, VideoMiniPlayerViewActions>;

export interface VideoMiniPlayerViewProps {
    vm: VideoMiniPlayerViewModel;
    /** The place where the app shows its player, 16:9 under the bar */
    children?: ReactNode;
    /** Pressed on the bar: starts dragging the window */
    onStartMoving?: (event: MouseEvent) => void;
}

function BarButton({
    label,
    onClick,
    children,
}: {
    label: string;
    onClick: () => void;
    children: JSX.Element;
}): JSX.Element {
    return (
        <IconButton size="28px" tooltip={label} aria-label={label} onClick={onClick}>
            {children}
        </IconButton>
    );
}

/**
 * The small floating window a video goes on playing in when its message is out of view: a bar with
 * the title and the buttons (play or pause for the app's own player, back to the message, full
 * screen, close), over the player.
 */
export function VideoMiniPlayerView({ vm, children, onStartMoving }: Readonly<VideoMiniPlayerViewProps>): JSX.Element {
    const { translate: _t } = useI18n();
    const { title, providerName, paused } = useViewModel(vm);

    return (
        // Double clicks are the call window's (it opens its room), not this one's
        <section
            className={styles.window}
            aria-label={_t("intercom|embeds|mini_player")}
            onDoubleClick={(event) => event.stopPropagation()}
        >
            <div className={styles.bar} onMouseDown={onStartMoving}>
                <span className={styles.label}>
                    {providerName && <span className={styles.provider}>{providerName}</span>}
                    <span className={styles.title} title={title}>
                        {title}
                    </span>
                </span>
                {paused !== undefined && (
                    <BarButton
                        label={paused ? _t("intercom|embeds|play_video") : _t("intercom|embeds|pause_video")}
                        onClick={vm.onTogglePaused}
                    >
                        {paused ? <PlaySolidIcon /> : <PauseSolidIcon />}
                    </BarButton>
                )}
                <BarButton label={_t("intercom|embeds|back_to_message")} onClick={vm.onBackToMessage}>
                    <PopInIcon />
                </BarButton>
                <BarButton label={_t("intercom|embeds|full_screen")} onClick={vm.onFullScreen}>
                    <FullScreenIcon />
                </BarButton>
                <BarButton label={_t("action|close")} onClick={vm.onClose}>
                    <CloseIcon />
                </BarButton>
            </div>
            <div className={styles.screen}>{children}</div>
        </section>
    );
}

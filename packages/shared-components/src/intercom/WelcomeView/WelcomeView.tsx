/*
 * Copyright 2026 InterCom contributors
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import React, { type JSX, type ReactNode, useId } from "react";
import { Button, Heading, InlineSpinner } from "@vector-im/compound-web";
import ChevronRightIcon from "@vector-im/compound-design-tokens/assets/web/icons/chevron-right";
import CloseIcon from "@vector-im/compound-design-tokens/assets/web/icons/close";
import VolumeOnIcon from "@vector-im/compound-design-tokens/assets/web/icons/volume-on";

import styles from "./WelcomeView.module.css";
import { type ViewModel, useViewModel } from "../../core/viewmodel";
import { useI18n } from "../../core/i18n/i18nContext";
import { type RenderIntercomAvatar, renderIntercomAvatar } from "../IntercomAvatar/IntercomAvatar";

/** What a channel is: a text channel is drawn with "#", a voice channel with a speaker. */
export type WelcomeChannelKind = "text" | "voice";

/** One channel to start in. */
export interface WelcomeChannelRow {
    roomId: string;
    /** What the space calls it, e.g. "Say hello" */
    title: string;
    /** Drawn as text in place of the channel's sign; absent for none */
    emoji?: string;
    kind: WelcomeChannelKind;
    /** The channel's own name, e.g. "hello"; absent while it is not known */
    name?: string;
    /** Whether the channel is being joined */
    joining: boolean;
    /** Why joining it failed, shown under it */
    error?: string;
}

export interface WelcomeViewSnapshot {
    spaceId: string;
    spaceName: string;
    /** HTTP URL of the space's picture, if there is one */
    spaceAvatarUrl?: string;
    /** Plain text, line breaks kept */
    description?: string;
    channels: WelcomeChannelRow[];
}

export interface WelcomeViewActions {
    /** Opens a channel, joining it first where the user is not in it */
    onOpenChannel: (roomId: string) => void;
    /** "Got it", the close button, Escape or a click outside */
    onDismiss: () => void;
}

export type WelcomeViewModel = ViewModel<WelcomeViewSnapshot, WelcomeViewActions>;

interface WelcomeViewProps {
    vm: WelcomeViewModel;
    /** Draws the space's avatar; without it Compound's avatar is used */
    renderAvatar?: RenderIntercomAvatar;
}

/** The sign of a channel without an emoji: "#" for a text channel, a speaker for a voice channel. */
function ChannelSign({ kind }: Readonly<{ kind: WelcomeChannelKind }>): JSX.Element {
    if (kind === "voice") return <VolumeOnIcon width="20px" height="20px" />;
    return (
        <svg width="20" height="20" viewBox="0 0 20 20" fill="none">
            <path
                d="M7.9 3.5 6.4 16.5M13.6 3.5l-1.5 13M3.6 7.4h13.3M3.1 12.6h13.3"
                stroke="currentColor"
                strokeWidth="1.7"
                strokeLinecap="round"
            />
        </svg>
    );
}

function ChannelRow({
    channel,
    first,
    onOpen,
}: Readonly<{ channel: WelcomeChannelRow; first: boolean; onOpen: (roomId: string) => void }>): JSX.Element {
    const { translate: _t } = useI18n();
    const errorId = useId();
    let name: ReactNode = null;
    if (channel.name) {
        name =
            channel.kind === "voice"
                ? _t("intercom|welcome|voice_channel_name", { name: channel.name })
                : `#${channel.name}`;
    }
    return (
        <li className={styles.channelItem}>
            <button
                type="button"
                className={styles.channel}
                data-kind={channel.kind}
                aria-busy={channel.joining}
                aria-describedby={channel.error ? errorId : undefined}
                // Focus starts on the first channel, or on Got it where there is none
                autoFocus={first}
                onClick={() => {
                    if (!channel.joining) onOpen(channel.roomId);
                }}
            >
                <span className={styles.sign} aria-hidden>
                    {channel.emoji ? (
                        <span className={styles.emoji}>{channel.emoji}</span>
                    ) : (
                        <ChannelSign kind={channel.kind} />
                    )}
                </span>
                <span className={styles.channelText}>
                    <span className={styles.channelTitle}>{channel.title}</span>
                    {name && <span className={styles.channelName}>{name}</span>}
                </span>
                {channel.joining ? (
                    <span className={styles.trailing}>
                        <InlineSpinner size={18} role="img" aria-label={_t("intercom|welcome|joining")} />
                    </span>
                ) : (
                    <ChevronRightIcon className={styles.trailing} width="20px" height="20px" aria-hidden />
                )}
            </button>
            {channel.error && (
                <p id={errorId} className={styles.error} role="alert">
                    {channel.error}
                </p>
            )}
        </li>
    );
}

/**
 * The welcome screen of a space, the body of a dialog: the space's avatar, "Welcome to <space>!",
 * its description, and under "Get started" a row per channel that opens it (joining it first
 * where the user is not in it, with a spinner in the row, and the error under it if that fails).
 * At the foot "Got it". Whoever shows it gives it the frame, Escape and the click outside.
 */
export function WelcomeView({ vm, renderAvatar }: Readonly<WelcomeViewProps>): JSX.Element {
    const { translate: _t } = useI18n();
    const { spaceId, spaceName, spaceAvatarUrl, description, channels } = useViewModel(vm);
    const titleId = useId();
    const startedId = useId();
    return (
        <section className={styles.root} aria-labelledby={titleId} data-testid="intercom-welcome">
            <div className={styles.scroll}>
                <header className={styles.head}>
                    <div className={styles.avatar}>
                        {renderIntercomAvatar(
                            { id: spaceId, name: spaceName, url: spaceAvatarUrl, size: "64px" },
                            renderAvatar,
                        )}
                    </div>
                    <Heading as="h2" size="md" weight="semibold" id={titleId} className={styles.title}>
                        {_t("intercom|welcome|title", { name: spaceName })}
                    </Heading>
                    {description && <p className={styles.description}>{description}</p>}
                </header>
                {channels.length > 0 && (
                    <section className={styles.started} aria-labelledby={startedId}>
                        <Heading as="h3" size="sm" weight="semibold" id={startedId} className={styles.startedHeading}>
                            {_t("intercom|welcome|get_started")}
                        </Heading>
                        <ul className={styles.channels}>
                            {channels.map((channel, index) => (
                                <ChannelRow
                                    key={channel.roomId}
                                    channel={channel}
                                    first={index === 0}
                                    onOpen={vm.onOpenChannel}
                                />
                            ))}
                        </ul>
                    </section>
                )}
            </div>
            <footer className={styles.foot}>
                <Button size="md" kind="primary" autoFocus={channels.length === 0} onClick={vm.onDismiss}>
                    {_t("intercom|welcome|got_it")}
                </Button>
            </footer>
            <button type="button" className={styles.close} aria-label={_t("action|close")} onClick={vm.onDismiss}>
                <CloseIcon width="20px" height="20px" aria-hidden />
            </button>
        </section>
    );
}

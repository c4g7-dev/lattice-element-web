/*
 * Copyright 2026 InterCom contributors
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import React, { type JSX, type ReactNode, useId } from "react";
import classNames from "classnames";
import { Button, IconButton, Text, ToggleInput } from "@vector-im/compound-web";
import {
    ArrowDownIcon,
    ArrowUpIcon,
    DeleteIcon,
    PlusIcon,
    VisibilityOnIcon,
} from "@vector-im/compound-design-tokens/assets/web/icons";

import { type ViewModel, useViewModel } from "../../core/viewmodel";
import { useI18n } from "../../core/i18n/i18nContext";
import { type WelcomeChannelKind } from "../WelcomeView";
import styles from "./WelcomeSettingsView.module.css";

/** A channel of the space that can be picked. */
export interface WelcomeChannelOption {
    roomId: string;
    /** The channel's own name, e.g. "hello" */
    name: string;
    kind: WelcomeChannelKind;
}

/** Why a title cannot be saved. */
export type WelcomeTitleProblem = "empty" | "too_long";

/** One channel to start in, as it is edited. */
export interface WelcomeSettingsChannel {
    /** Stays the same while the channel is edited and moved */
    key: string;
    roomId: string;
    title: string;
    /** How many characters the title has, as they are counted for its limit */
    titleLength: number;
    titleProblem?: WelcomeTitleProblem;
    /** What is typed as its emoji; empty for none */
    emoji: string;
    /** Whether the emoji has more characters than it may */
    emojiTooLong: boolean;
    /** Whether the room is not a child of the space (any more): it is kept, but not shown */
    notInSpace: boolean;
}

/** How long things may be, and how many channels there may be. */
export interface WelcomeSettingsLimits {
    description: number;
    title: number;
    emoji: number;
    channels: number;
}

export interface WelcomeSettingsViewSnapshot {
    /** Whether new members are shown the welcome screen */
    enabled: boolean;
    description: string;
    /** How many characters the description has, as they are counted for its limit */
    descriptionLength: number;
    channels: WelcomeSettingsChannel[];
    /** The space's channels, in the order of its room list */
    options: WelcomeChannelOption[];
    limits: WelcomeSettingsLimits;
    /** Whether another channel can be added: fewer than the limit, and a channel left to pick */
    canAddChannel: boolean;
    /** Whether there is something to see in the preview */
    canPreview: boolean;
    /** Whether anything was changed since the last save */
    dirty: boolean;
    /** Whether the changes can be saved as they are */
    canSave: boolean;
    /** Whether a save is on its way */
    saving: boolean;
    /** Whether the last save failed */
    saveFailed: boolean;
}

export interface WelcomeSettingsViewActions {
    setEnabled: (enabled: boolean) => void;
    setDescription: (description: string) => void;
    /** Adds a row for the first channel that is not in the list yet */
    addChannel: () => void;
    removeChannel: (key: string) => void;
    /** Moves a channel to `index` in the list, 0 being the first */
    moveChannel: (key: string, index: number) => void;
    setChannelRoom: (key: string, roomId: string) => void;
    setChannelTitle: (key: string, title: string) => void;
    setChannelEmoji: (key: string, emoji: string) => void;
    /** Opens the welcome screen as it would be with the values that are not saved */
    preview: () => void;
    save: () => void;
    /** Throws away the changes that are not saved */
    cancel: () => void;
}

export type WelcomeSettingsViewModel = ViewModel<WelcomeSettingsViewSnapshot, WelcomeSettingsViewActions>;

/** What the app's emoji picker is given: it calls `onPick` with the emoji that was picked. */
export interface WelcomeEmojiPickerProps {
    /** The picker button's label, e.g. "Pick an emoji for channel 1" */
    label: string;
    onPick: (emoji: string) => void;
}

interface WelcomeSettingsViewProps {
    vm: WelcomeSettingsViewModel;
    /** Draws a button that opens the app's emoji picker next to each emoji field; without it, the field alone */
    renderEmojiPicker?: (props: WelcomeEmojiPickerProps) => ReactNode;
}

/** "12/40", as a counter under or beside a field. */
function Counter({ length, limit, id }: Readonly<{ length: number; limit: number; id?: string }>): JSX.Element {
    return (
        <span id={id} className={classNames(styles.counter, { [styles.over]: length > limit })} aria-live="polite">
            {length}/{limit}
        </span>
    );
}

function ChannelEditor({
    vm,
    channel,
    index,
    count,
    options,
    taken,
    limits,
    renderEmojiPicker,
}: Readonly<{
    vm: WelcomeSettingsViewModel;
    channel: WelcomeSettingsChannel;
    index: number;
    count: number;
    options: WelcomeChannelOption[];
    taken: Set<string>;
    limits: WelcomeSettingsLimits;
    renderEmojiPicker?: (props: WelcomeEmojiPickerProps) => ReactNode;
}>): JSX.Element {
    const { translate: _t } = useI18n();
    const problemId = useId();
    const counterId = useId();
    const number = index + 1;
    const isVoice = options.find((option) => option.roomId === channel.roomId)?.kind === "voice";
    const optionLabel = (option: WelcomeChannelOption): string =>
        option.kind === "voice" ? _t("intercom|welcome|voice_channel_name", { name: option.name }) : `#${option.name}`;

    const problems: string[] = [];
    if (channel.notInSpace) problems.push(_t("intercom|welcome|settings|not_in_space"));
    if (channel.titleProblem === "empty") problems.push(_t("intercom|welcome|settings|title_empty"));
    if (channel.titleProblem === "too_long") {
        problems.push(_t("intercom|welcome|settings|title_too_long", { max: limits.title }));
    }
    if (channel.emojiTooLong) problems.push(_t("intercom|welcome|settings|emoji_too_long", { max: limits.emoji }));
    const hasProblem = channel.titleProblem !== undefined || channel.emojiTooLong;

    return (
        <li className={styles.channel}>
            <div className={styles.channelTop}>
                <span className={styles.number} aria-hidden>
                    {number}
                </span>
                <select
                    className={classNames(styles.input, styles.select, { [styles.invalid]: channel.notInSpace })}
                    value={channel.roomId}
                    aria-label={_t("intercom|welcome|settings|channel_picker_label", { number })}
                    onChange={(e) => vm.setChannelRoom(channel.key, e.currentTarget.value)}
                >
                    {channel.notInSpace && (
                        <option value={channel.roomId} disabled>
                            {_t("intercom|welcome|settings|not_in_space_option")}
                        </option>
                    )}
                    {options.map((option) => (
                        <option
                            key={option.roomId}
                            value={option.roomId}
                            disabled={option.roomId !== channel.roomId && taken.has(option.roomId)}
                        >
                            {optionLabel(option)}
                        </option>
                    ))}
                </select>
                <div className={styles.rowButtons}>
                    <IconButton
                        size="28px"
                        tooltip={_t("intercom|welcome|settings|move_up", { number })}
                        disabled={index === 0}
                        onClick={() => vm.moveChannel(channel.key, index - 1)}
                    >
                        <ArrowUpIcon />
                    </IconButton>
                    <IconButton
                        size="28px"
                        tooltip={_t("intercom|welcome|settings|move_down", { number })}
                        disabled={index === count - 1}
                        onClick={() => vm.moveChannel(channel.key, index + 1)}
                    >
                        <ArrowDownIcon />
                    </IconButton>
                    <IconButton
                        size="28px"
                        kind="secondary"
                        tooltip={_t("intercom|welcome|settings|remove", { number })}
                        onClick={() => vm.removeChannel(channel.key)}
                    >
                        <DeleteIcon />
                    </IconButton>
                </div>
            </div>
            <div className={styles.channelBottom}>
                <div className={styles.emojiField}>
                    <input
                        className={classNames(styles.input, styles.emojiInput, {
                            [styles.invalid]: channel.emojiTooLong,
                        })}
                        value={channel.emoji}
                        // Without an emoji the welcome screen shows # for a text channel and a speaker for a voice one
                        placeholder={isVoice ? undefined : "#"}
                        spellCheck={false}
                        aria-label={_t("intercom|welcome|settings|emoji_label", { number })}
                        aria-invalid={channel.emojiTooLong}
                        aria-describedby={hasProblem ? problemId : undefined}
                        onChange={(e) => vm.setChannelEmoji(channel.key, e.currentTarget.value)}
                    />
                    {renderEmojiPicker?.({
                        label: _t("intercom|welcome|settings|emoji_picker_label", { number }),
                        onPick: (emoji) => vm.setChannelEmoji(channel.key, emoji),
                    })}
                </div>
                <div className={styles.titleField}>
                    <input
                        className={classNames(styles.input, styles.titleInput, {
                            [styles.invalid]: channel.titleProblem,
                        })}
                        value={channel.title}
                        placeholder={_t("intercom|welcome|settings|title_placeholder")}
                        aria-label={_t("intercom|welcome|settings|title_label", { number })}
                        aria-invalid={channel.titleProblem !== undefined}
                        aria-describedby={classNames(counterId, { [problemId]: hasProblem })}
                        onChange={(e) => vm.setChannelTitle(channel.key, e.currentTarget.value)}
                    />
                    <Counter id={counterId} length={channel.titleLength} limit={limits.title} />
                </div>
            </div>
            {problems.length > 0 && (
                <Text size="sm" id={problemId} className={styles.problem}>
                    {problems.join(" ")}
                </Text>
            )}
        </li>
    );
}

/**
 * Space settings → Welcome screen: whether new members are shown it, its description, and the
 * channels to get started in, up to five, each with its channel, title and emoji, to reorder and
 * remove; Preview opens the real welcome screen with the values that are not saved, Save writes
 * them and Cancel throws them away.
 */
export function WelcomeSettingsView({ vm, renderEmojiPicker }: Readonly<WelcomeSettingsViewProps>): JSX.Element {
    const { translate: _t } = useI18n();
    const {
        enabled,
        description,
        descriptionLength,
        channels,
        options,
        limits,
        canAddChannel,
        canPreview,
        dirty,
        canSave,
        saving,
        saveFailed,
    } = useViewModel(vm);
    const enabledId = useId();
    const descriptionId = useId();
    const descriptionCounterId = useId();
    const descriptionProblemId = useId();
    const channelsHeadingId = useId();
    const taken = new Set(channels.map((channel) => channel.roomId));
    const descriptionTooLong = descriptionLength > limits.description;

    return (
        <div className={styles.root}>
            <Text size="sm" className={styles.intro}>
                {_t("intercom|welcome|settings|intro")}
            </Text>

            <div className={styles.toggleRow}>
                <label htmlFor={enabledId} className={styles.label}>
                    {_t("intercom|welcome|settings|enabled")}
                </label>
                <ToggleInput
                    id={enabledId}
                    checked={enabled}
                    onChange={(e) => vm.setEnabled(e.currentTarget.checked)}
                />
            </div>

            <div className={styles.field}>
                <label htmlFor={descriptionId} className={styles.label}>
                    {_t("intercom|welcome|settings|description_label")}
                </label>
                <textarea
                    id={descriptionId}
                    className={classNames(styles.input, styles.textarea, { [styles.invalid]: descriptionTooLong })}
                    value={description}
                    rows={4}
                    placeholder={_t("intercom|welcome|settings|description_placeholder")}
                    aria-invalid={descriptionTooLong}
                    aria-describedby={classNames(descriptionCounterId, { [descriptionProblemId]: descriptionTooLong })}
                    onChange={(e) => vm.setDescription(e.currentTarget.value)}
                />
                <div className={styles.fieldFoot}>
                    {descriptionTooLong ? (
                        <Text size="sm" id={descriptionProblemId} className={styles.problem}>
                            {_t("intercom|welcome|settings|description_too_long", { max: limits.description })}
                        </Text>
                    ) : (
                        <span />
                    )}
                    <Counter id={descriptionCounterId} length={descriptionLength} limit={limits.description} />
                </div>
            </div>

            <section className={styles.field} aria-labelledby={channelsHeadingId}>
                <div className={styles.channelsHead}>
                    <Text as="h3" size="md" weight="semibold" id={channelsHeadingId} className={styles.heading}>
                        {_t("intercom|welcome|settings|channels_heading")}
                    </Text>
                    <span className={styles.channelCount}>
                        {channels.length}/{limits.channels}
                    </span>
                </div>
                <Text size="sm" className={styles.hint}>
                    {options.length === 0
                        ? _t("intercom|welcome|settings|no_channels")
                        : _t("intercom|welcome|settings|channels_hint")}
                </Text>
                {channels.length > 0 && (
                    <ol className={styles.channels}>
                        {channels.map((channel, index) => (
                            <ChannelEditor
                                key={channel.key}
                                vm={vm}
                                channel={channel}
                                index={index}
                                count={channels.length}
                                options={options}
                                taken={taken}
                                limits={limits}
                                renderEmojiPicker={renderEmojiPicker}
                            />
                        ))}
                    </ol>
                )}
                <div>
                    <Button
                        kind="secondary"
                        size="md"
                        Icon={PlusIcon}
                        disabled={!canAddChannel}
                        onClick={vm.addChannel}
                    >
                        {_t("intercom|welcome|settings|add_channel")}
                    </Button>
                </div>
            </section>

            {saveFailed && (
                <Text size="sm" className={styles.problem} role="alert">
                    {_t("intercom|welcome|settings|save_failed")}
                </Text>
            )}

            <div className={styles.buttons}>
                <Button kind="primary" size="md" disabled={!dirty || !canSave || saving} onClick={vm.save}>
                    {_t("action|save")}
                </Button>
                <Button kind="secondary" size="md" disabled={!dirty || saving} onClick={vm.cancel}>
                    {_t("action|cancel")}
                </Button>
                <Button
                    kind="tertiary"
                    size="md"
                    Icon={VisibilityOnIcon}
                    className={styles.previewButton}
                    disabled={!canPreview}
                    onClick={vm.preview}
                >
                    {_t("intercom|welcome|settings|preview")}
                </Button>
            </div>
        </div>
    );
}

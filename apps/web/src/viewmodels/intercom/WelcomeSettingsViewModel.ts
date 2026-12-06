/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { EventType, type MatrixClient, type MatrixEvent, type Room, RoomStateEvent } from "matrix-js-sdk/src/matrix";
import { logger } from "matrix-js-sdk/src/logger";
import {
    BaseViewModel,
    type WelcomeChannelOption,
    type WelcomeSettingsChannel,
    type WelcomeSettingsViewActions,
    type WelcomeSettingsViewSnapshot,
} from "@element-hq/web-shared-components";

import {
    characterCount,
    childRoomIds,
    childVia,
    cleanDescription,
    cleanEmoji,
    cleanTitle,
    type LatticeWelcome,
    MAX_DESCRIPTION_LENGTH,
    MAX_EMOJI_LENGTH,
    MAX_TITLE_LENGTH,
    MAX_WELCOME_CHANNELS,
    parseWelcome,
    readWelcome,
    WELCOME_EVENT_TYPE,
    type WelcomeChannel,
    welcomeContent,
    welcomeToShow,
} from "../../intercom/welcome/LatticeWelcome";
import { channelInfo, type ChannelInfo, loadChildrenInfo } from "../../intercom/welcome/WelcomeChannels";
import { markWelcomeSeen } from "../../intercom/welcome/WelcomeSeen";

interface Props {
    client: MatrixClient;
    spaceId: string;
    /** Opens the welcome screen with values that are not saved */
    onPreview: (welcome: LatticeWelcome) => void;
}

/** A channel as it is edited: what is typed, and the entry it was read from. */
interface DraftChannel {
    key: string;
    roomId: string;
    title: string;
    emoji: string;
    /** The entry as it was in the event, so that a save keeps the fields this app does not know */
    raw: Record<string, unknown>;
}

/** The welcome screen as it is edited. */
interface Draft {
    enabled: boolean;
    description: string;
    channels: DraftChannel[];
}

/** What a welcome screen amounts to once written, to tell whether a draft differs from what the space has. */
function normalise(
    enabled: boolean,
    description: string | undefined,
    channels: ReadonlyArray<{ roomId: string; title: string; emoji?: string }>,
): string {
    return JSON.stringify({
        enabled,
        description: cleanDescription(description) ?? "",
        channels: channels.map((channel) => [channel.roomId, channel.title.trim(), (channel.emoji ?? "").trim()]),
    });
}

/** A title of at most the limit's length: the start of a channel's name. */
function titleFromName(name: string): string {
    return Array.from(name.trim()).slice(0, MAX_TITLE_LENGTH).join("").trim();
}

/**
 * Space settings → Welcome screen: the welcome screen of a space as it is edited, its channels
 * picked among the children of the space. Nothing is sent until Save, which reads the event as
 * the server last sent it and writes it whole, keeping what this app does not know; Cancel goes
 * back to what the space has. While nothing is changed, the editor follows the space.
 */
export class WelcomeSettingsViewModel
    extends BaseViewModel<WelcomeSettingsViewSnapshot, Props>
    implements WelcomeSettingsViewActions
{
    /** The welcome screen as the space has it (or as the last save wrote it) */
    private base: LatticeWelcome;
    private draft: Draft;
    private saving = false;
    private saveFailed = false;
    private hierarchy?: ReadonlyMap<string, ChannelInfo>;
    private nextKey = 0;

    public constructor(props: Props) {
        super(props, {
            enabled: false,
            description: "",
            descriptionLength: 0,
            channels: [],
            options: [],
            limits: {
                description: MAX_DESCRIPTION_LENGTH,
                title: MAX_TITLE_LENGTH,
                emoji: MAX_EMOJI_LENGTH,
                channels: MAX_WELCOME_CHANNELS,
            },
            canAddChannel: false,
            canPreview: false,
            dirty: false,
            canSave: false,
            saving: false,
            saveFailed: false,
        });
        this.base = this.space ? readWelcome(this.space) : parseWelcome(undefined);
        this.draft = this.draftOf(this.base);
        this.disposables.trackListener(
            props.client,
            RoomStateEvent.Events,
            this.onStateEvent as (...args: unknown[]) => void,
        );
        this.refresh();
        void this.loadNames();
    }

    private get space(): Room | null {
        return this.props.client.getRoom(this.props.spaceId);
    }

    /** Children of the space the user is not in are named after what the server says of them. */
    private async loadNames(): Promise<void> {
        const hierarchy = await loadChildrenInfo(this.props.client, this.props.spaceId);
        if (this.isDisposed) return;
        this.hierarchy = hierarchy;
        this.refresh();
    }

    /** A draft of `welcome`, the rows of the draft before it keeping their keys. */
    private draftOf(welcome: LatticeWelcome, before?: Draft): Draft {
        const keys = new Map(before?.channels.map((channel) => [channel.roomId, channel.key]));
        return {
            enabled: welcome.enabled,
            description: welcome.description ?? "",
            channels: welcome.channels.map((channel) => ({
                key: keys.get(channel.roomId) ?? this.newKey(),
                roomId: channel.roomId,
                title: channel.title,
                emoji: channel.emoji ?? "",
                raw: channel.raw,
            })),
        };
    }

    private newKey(): string {
        return `channel-${++this.nextKey}`;
    }

    private get dirty(): boolean {
        const { draft, base } = this;
        return (
            normalise(draft.enabled, draft.description, draft.channels) !==
            normalise(base.enabled, base.description, base.channels)
        );
    }

    /** The draft as a welcome screen; channels without a valid title are left out. */
    private draftWelcome(): LatticeWelcome {
        const channels: WelcomeChannel[] = [];
        for (const channel of this.draft.channels) {
            const title = cleanTitle(channel.title);
            if (title !== null) {
                channels.push({ roomId: channel.roomId, title, emoji: cleanEmoji(channel.emoji), raw: channel.raw });
            }
        }
        return { enabled: this.draft.enabled, description: cleanDescription(this.draft.description), channels };
    }

    private readonly onStateEvent = (event: MatrixEvent): void => {
        if (event.getRoomId() !== this.props.spaceId) return;
        const type = event.getType();
        if (type === WELCOME_EVENT_TYPE && event.getStateKey() === "") {
            const wasDirty = this.dirty;
            this.base = this.space ? readWelcome(this.space) : this.base;
            // Follow the space while nothing is changed; keep what the user is changing otherwise
            if (!wasDirty && !this.saving) this.draft = this.draftOf(this.base, this.draft);
            this.refresh();
        } else if (type === EventType.SpaceChild) {
            this.refresh();
        }
    };

    /** The children of the space that are channels, text channels first, each kind by name. */
    private options(space: Room | null): WelcomeChannelOption[] {
        if (!space) return [];
        const { client } = this.props;
        const options: WelcomeChannelOption[] = [];
        for (const roomId of childRoomIds(space)) {
            const info = channelInfo(client, roomId, this.hierarchy);
            if (info.isSpace) continue;
            options.push({ roomId, name: info.name ?? roomId, kind: info.kind });
        }
        return options.sort(
            (a, b) =>
                (a.kind === b.kind ? 0 : a.kind === "text" ? -1 : 1) ||
                a.name.localeCompare(b.name) ||
                (a.roomId < b.roomId ? -1 : 1),
        );
    }

    private refresh(): void {
        const space = this.space;
        const options = this.options(space);
        const taken = new Set(this.draft.channels.map((channel) => channel.roomId));
        const channels: WelcomeSettingsChannel[] = this.draft.channels.map((channel) => {
            const trimmed = channel.title.trim();
            const titleLength = characterCount(trimmed);
            return {
                key: channel.key,
                roomId: channel.roomId,
                title: channel.title,
                titleLength,
                titleProblem: titleLength === 0 ? "empty" : titleLength > MAX_TITLE_LENGTH ? "too_long" : undefined,
                emoji: channel.emoji,
                emojiTooLong: characterCount(channel.emoji.trim()) > MAX_EMOJI_LENGTH,
                notInSpace: !space || childVia(space, channel.roomId) === null,
            };
        });
        const descriptionLength = characterCount(this.draft.description.trim());
        const canSave =
            descriptionLength <= MAX_DESCRIPTION_LENGTH &&
            channels.length <= MAX_WELCOME_CHANNELS &&
            channels.every((channel) => channel.titleProblem === undefined && !channel.emojiTooLong);
        this.snapshot.merge({
            enabled: this.draft.enabled,
            description: this.draft.description,
            descriptionLength,
            channels,
            options,
            canAddChannel:
                channels.length < MAX_WELCOME_CHANNELS && options.some((option) => !taken.has(option.roomId)),
            canPreview: !!space && welcomeToShow(space, this.draftWelcome(), true) !== null,
            dirty: this.dirty,
            canSave,
            saving: this.saving,
            saveFailed: this.saveFailed,
        });
    }

    private change(change: (draft: Draft) => Draft): void {
        this.draft = change(this.draft);
        this.saveFailed = false;
        this.refresh();
    }

    private changeChannel(key: string, change: (channel: DraftChannel) => DraftChannel): void {
        this.change((draft) => ({
            ...draft,
            channels: draft.channels.map((channel) => (channel.key === key ? change(channel) : channel)),
        }));
    }

    public setEnabled = (enabled: boolean): void => {
        this.change((draft) => ({ ...draft, enabled }));
    };

    public setDescription = (description: string): void => {
        this.change((draft) => ({ ...draft, description }));
    };

    public addChannel = (): void => {
        if (this.draft.channels.length >= MAX_WELCOME_CHANNELS) return;
        const taken = new Set(this.draft.channels.map((channel) => channel.roomId));
        const option = this.snapshot.current.options.find((candidate) => !taken.has(candidate.roomId));
        if (!option) return;
        this.change((draft) => ({
            ...draft,
            channels: [
                ...draft.channels,
                { key: this.newKey(), roomId: option.roomId, title: titleFromName(option.name), emoji: "", raw: {} },
            ],
        }));
    };

    public removeChannel = (key: string): void => {
        this.change((draft) => ({ ...draft, channels: draft.channels.filter((channel) => channel.key !== key) }));
    };

    public moveChannel = (key: string, index: number): void => {
        const from = this.draft.channels.findIndex((channel) => channel.key === key);
        if (from < 0) return;
        const to = Math.max(0, Math.min(this.draft.channels.length - 1, index));
        if (from === to) return;
        this.change((draft) => {
            const channels = [...draft.channels];
            const [moved] = channels.splice(from, 1);
            channels.splice(to, 0, moved);
            return { ...draft, channels };
        });
    };

    public setChannelRoom = (key: string, roomId: string): void => {
        // A room is listed once: the first entry for a room would win anyway
        if (this.draft.channels.some((channel) => channel.roomId === roomId && channel.key !== key)) return;
        const names = new Map(this.snapshot.current.options.map((option) => [option.roomId, option.name]));
        this.changeChannel(key, (channel) => {
            const before = names.get(channel.roomId);
            const after = names.get(roomId);
            // A title that was the channel's name, or none, follows the channel
            const follows =
                channel.title.trim() === "" || (before !== undefined && channel.title === titleFromName(before));
            return { ...channel, roomId, title: follows && after ? titleFromName(after) : channel.title };
        });
    };

    public setChannelTitle = (key: string, title: string): void => {
        this.changeChannel(key, (channel) => ({ ...channel, title }));
    };

    public setChannelEmoji = (key: string, emoji: string): void => {
        this.changeChannel(key, (channel) => ({ ...channel, emoji }));
    };

    public preview = (): void => {
        this.props.onPreview(this.draftWelcome());
    };

    public save = (): void => {
        void this.doSave();
    };

    private async doSave(): Promise<void> {
        if (this.saving || !this.snapshot.current.canSave) return;
        const { client, spaceId } = this.props;
        this.saving = true;
        this.saveFailed = false;
        this.refresh();
        try {
            // The event as the server last sent it, so that what this app does not know is kept
            const previous = this.space?.currentState.getStateEvents(WELCOME_EVENT_TYPE, "")?.getContent();
            const content = welcomeContent(previous, this.draftWelcome());
            await client.sendStateEvent(spaceId, WELCOME_EVENT_TYPE, content, "");
            if (this.isDisposed) return;
            this.base = parseWelcome(content);
            this.draft = this.draftOf(this.base, this.draft);
            // Who wrote the welcome screen has seen it: it is not shown to them when they open the space
            markWelcomeSeen(client, [spaceId]).catch((error) =>
                logger.warn(`Lattice welcome: could not note ${spaceId} as seen`, error),
            );
        } catch (error) {
            logger.warn(`Lattice welcome: could not save the welcome screen of ${spaceId}`, error);
            this.saveFailed = true;
        } finally {
            this.saving = false;
            if (!this.isDisposed) this.refresh();
        }
    }

    public cancel = (): void => {
        this.draft = this.draftOf(this.base, this.draft);
        this.saveFailed = false;
        this.refresh();
    };
}

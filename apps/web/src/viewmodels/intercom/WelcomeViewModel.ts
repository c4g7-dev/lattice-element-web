/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { type MatrixClient, type Room } from "matrix-js-sdk/src/matrix";
import { logger } from "matrix-js-sdk/src/logger";
import {
    BaseViewModel,
    type WelcomeChannelRow,
    type WelcomeViewActions,
    type WelcomeViewSnapshot,
} from "@element-hq/web-shared-components";

import { _t } from "../../languageHandler";
import { mediaFromMxc } from "../../customisations/Media";
import { childVia, type LatticeWelcome, readWelcome, welcomeToShow } from "../../intercom/welcome/LatticeWelcome";
import {
    channelInfo,
    type ChannelInfo,
    isJoined,
    joinErrorText,
    joinWelcomeChannel,
    loadChildrenInfo,
    viewChannel,
} from "../../intercom/welcome/WelcomeChannels";

interface Props {
    client: MatrixClient;
    spaceId: string;
    /** Values to show instead of the space's own: those the editor's preview has not saved yet */
    welcome?: LatticeWelcome;
    /** Got it, Close, Escape, a click outside, or a channel that was opened */
    onFinished: () => void;
}

/** The size the space's avatar is drawn at; the media helper scales it for the screen's pixels. */
const AVATAR_SIZE = 64;

/**
 * The welcome screen of a space: its avatar, name and description, and the channels to start in
 * that are children of the space, each with what the client (or else the space's hierarchy) knows
 * of it. Opening a channel the user is in shows it; one they are not in is joined first, through
 * the `via` of the space's `m.space.child`, with the error under its row if that fails.
 */
export class WelcomeViewModel extends BaseViewModel<WelcomeViewSnapshot, Props> implements WelcomeViewActions {
    private readonly joining = new Set<string>();
    private readonly errors = new Map<string, string>();
    private hierarchy?: ReadonlyMap<string, ChannelInfo>;

    public constructor(props: Props) {
        super(props, { spaceId: props.spaceId, spaceName: "", channels: [] });
        this.refresh();
        // Rooms the user is not in are named after what the server says of them
        if (this.snapshot.current.channels.some((channel) => channel.name === undefined)) void this.loadNames();
    }

    private get space(): Room | null {
        return this.props.client.getRoom(this.props.spaceId);
    }

    private async loadNames(): Promise<void> {
        const hierarchy = await loadChildrenInfo(this.props.client, this.props.spaceId);
        if (this.isDisposed) return;
        this.hierarchy = hierarchy;
        this.refresh();
    }

    private refresh(): void {
        const { client, spaceId, welcome } = this.props;
        const space = this.space;
        const shown = space ? welcomeToShow(space, welcome ?? readWelcome(space), welcome !== undefined) : null;
        const mxc = space?.getMxcAvatarUrl();
        const channels: WelcomeChannelRow[] = (shown?.channels ?? []).map((channel) => {
            const info = channelInfo(client, channel.roomId, this.hierarchy);
            return {
                roomId: channel.roomId,
                title: channel.title,
                emoji: channel.emoji,
                kind: info.kind,
                name: info.name,
                joining: this.joining.has(channel.roomId),
                error: this.errors.get(channel.roomId),
            };
        });
        this.snapshot.set({
            spaceId,
            spaceName: space?.name || _t("common|unnamed_space"),
            spaceAvatarUrl: (mxc && mediaFromMxc(mxc, client).getSquareThumbnailHttp(AVATAR_SIZE)) || undefined,
            description: shown?.description,
            channels,
        });
    }

    public onOpenChannel = (roomId: string): void => {
        void this.openChannel(roomId);
    };

    private async openChannel(roomId: string): Promise<void> {
        if (this.joining.has(roomId)) return;
        const { client } = this.props;
        if (isJoined(client, roomId)) {
            viewChannel(roomId);
            this.props.onFinished();
            return;
        }

        const space = this.space;
        const via = (space && childVia(space, roomId)) ?? [];
        this.joining.add(roomId);
        this.errors.delete(roomId);
        this.refresh();
        try {
            const joined = await joinWelcomeChannel(client, roomId, via);
            if (this.isDisposed) return;
            this.joining.delete(roomId);
            if (!joined) {
                this.refresh();
                return;
            }
            viewChannel(roomId);
            this.props.onFinished();
        } catch (error) {
            logger.warn(
                `Lattice welcome: could not join ${roomId} from the welcome screen of ${this.props.spaceId}`,
                error,
            );
            if (this.isDisposed) return;
            this.joining.delete(roomId);
            this.errors.set(roomId, joinErrorText(error));
            this.refresh();
        }
    }

    public onDismiss = (): void => {
        this.props.onFinished();
    };
}

/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import {
    BaseViewModel,
    type VideoMiniPlayerViewActions,
    type VideoMiniPlayerViewSnapshot,
} from "@element-hq/web-shared-components";

import { MiniPlayerStore, type MiniPlayerState } from "../../intercom/embeds/MiniPlayerStore";

interface Props {
    store?: MiniPlayerStore;
}

function snapshotOf({ video, paused }: MiniPlayerState): VideoMiniPlayerViewSnapshot {
    return {
        title: video?.title ?? "",
        providerName: video?.providerName ?? "",
        // A video site's player has its own play button
        paused: video && !video.frame ? paused : undefined,
    };
}

/** The bar of the mini player's window: what plays, and its buttons, which the store acts on. */
export class VideoMiniPlayerViewModel
    extends BaseViewModel<VideoMiniPlayerViewSnapshot, Props>
    implements VideoMiniPlayerViewActions
{
    public constructor(props: Props) {
        const store = props.store ?? MiniPlayerStore.instance;
        super(props, snapshotOf(store.getSnapshot()));
        this.disposables.track(store.subscribe(() => this.snapshot.merge(snapshotOf(store.getSnapshot()))));
    }

    private get store(): MiniPlayerStore {
        return this.props.store ?? MiniPlayerStore.instance;
    }

    public onTogglePaused = (): void => this.store.togglePaused();
    public onBackToMessage = (): void => this.store.backToMessage();
    public onFullScreen = (): void => this.store.fullScreen();
    public onClose = (): void => this.store.close();
}

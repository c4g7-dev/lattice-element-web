/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import React, { type JSX, useCallback, useEffect, useState } from "react";
import classNames from "classnames";
import { type MatrixEvent } from "matrix-js-sdk/src/matrix";
import { LinkCardsView, useCreateAutoDisposedViewModel } from "@element-hq/web-shared-components";

import { useMatrixClientContext } from "../../contexts/MatrixClientContext";
import { LinkCardsViewModel, type LinkPreviewSource } from "../../viewmodels/intercom/LinkCardsViewModel";
import { CardVideoSlot } from "./MiniPlayer";
import { videoKey } from "./MiniPlayerStore";
import { isWaitingForPreviews } from "./WaitingForPreviews";

interface Props {
    /** Upstream's previews of the message's links */
    previews: LinkPreviewSource;
    mxEvent: MatrixEvent;
    /** Whether previews are shown in this room, as the user's settings have it */
    visible: boolean;
    className?: string;
}

/**
 * Lattice's link cards under a text message, in place of upstream's previews: Discord-like cards,
 * and videos that play in them and go on in the mini player.
 */
export function LinkCardsBody({ previews, mxEvent, visible, className }: Readonly<Props>): JSX.Element {
    const client = useMatrixClientContext();
    const vm = useCreateAutoDisposedViewModel(
        () =>
            new LinkCardsViewModel({
                previews,
                mxEvent,
                visible,
                canHide: !!client && mxEvent.getSender() === client.getUserId(),
            }),
    );

    useEffect(() => {
        vm.setVisible(visible);
    }, [vm, visible]);

    // Our message that waits for its previews before it is sent: its cards come in after it, and grow into place
    const [arriveLater] = useState(() => isWaitingForPreviews(mxEvent));

    const eventId = mxEvent.getId() ?? "";
    const renderPlayer = useCallback((link: string) => <CardVideoSlot videoKey={videoKey(eventId, link)} />, [eventId]);

    return (
        <LinkCardsView
            vm={vm}
            renderPlayer={renderPlayer}
            className={classNames(className, { mx_IntercomLinkCards_arrive: arriveLater })}
        />
    );
}

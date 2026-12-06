/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import React, { type JSX } from "react";
import { type Room } from "matrix-js-sdk/src/matrix";
import { InvitePeopleView, useCreateAutoDisposedViewModel } from "@element-hq/web-shared-components";

import { _t } from "../../languageHandler";
import Modal from "../../Modal";
import BaseDialog from "../../components/views/dialogs/BaseDialog";
import { InvitePeopleViewModel } from "../../viewmodels/intercom/InvitePeopleViewModel";

interface Props {
    space: Room;
    onFinished: () => void;
}

/** "Invite friends to <Space>": inviting by name, and the space's invite link. */
export function InvitePeopleDialog({ space, onFinished }: Readonly<Props>): JSX.Element {
    const vm = useCreateAutoDisposedViewModel(
        () => new InvitePeopleViewModel({ client: space.client, space, onFinished }),
    );
    return (
        <BaseDialog
            className="mx_LatticeInvitePeopleDialog"
            title={_t("intercom|invites|dialog_title", { spaceName: space.name || _t("common|unnamed_space") })}
            onFinished={onFinished}
            hasCancel
            fixedWidth={false}
        >
            <InvitePeopleView vm={vm} />
        </BaseDialog>
    );
}

/** Shows "Invite people" for a space. */
export function showInvitePeopleDialog(space: Room): void {
    Modal.createDialog(InvitePeopleDialog, { space }, "mx_LatticeInvitePeopleDialog_wrapper");
}

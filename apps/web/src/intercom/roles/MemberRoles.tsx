/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import React, { type JSX, type ReactNode } from "react";
import {
    MemberRoleChipsView,
    MemberRolesContextMenu,
    MemberRolesView,
    useCreateAutoDisposedViewModel,
    useViewModel,
} from "@element-hq/web-shared-components";

import { useMatrixClientContext } from "../../contexts/MatrixClientContext";
import { MemberRolesViewModel } from "../../viewmodels/intercom/MemberRolesViewModel";

interface MemberProps {
    /** The room the member is looked at in */
    roomId: string;
    userId: string;
    /** The member's name */
    name: string;
}

function useMemberRolesViewModel({ roomId, userId, name }: MemberProps): MemberRolesViewModel {
    const client = useMatrixClientContext();
    return useCreateAutoDisposedViewModel(() => new MemberRolesViewModel({ client, roomId, userId, memberName: name }));
}

/** A member's roles as chips, in their info panel. */
export function MemberRoleChips(props: Readonly<MemberProps>): JSX.Element {
    return <MemberRoleChipsView vm={useMemberRolesViewModel(props)} />;
}

/**
 * The Roles section of a member's info panel, a checkbox per role for users who may give roles,
 * in a block of the panel of its own. Nothing is drawn for other users, nor where no roles apply.
 */
export function MemberRolesSection(props: Readonly<MemberProps>): JSX.Element | null {
    const vm = useMemberRolesViewModel(props);
    const { canAssign, options } = useViewModel(vm);
    if (!canAssign || options.length === 0) return null;
    return (
        <div className="mx_UserInfo_container">
            <MemberRolesView vm={vm} />
        </div>
    );
}

/** Gives a member's row in the member list a context menu with a checkbox per role. */
export function MemberRolesMenu(props: Readonly<MemberProps & { children: ReactNode }>): JSX.Element {
    return <MemberRolesContextMenu vm={useMemberRolesViewModel(props)}>{props.children}</MemberRolesContextMenu>;
}

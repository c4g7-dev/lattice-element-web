/*
 * Copyright 2026 Element Creations Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */
import {
    BaseViewModel,
    type RoleColour,
    type DisambiguatedProfileViewActions,
    type DisambiguatedProfileViewSnapshot,
    type DisambiguatedProfileViewModel as DisambiguatedProfileViewModelInterface,
    type UserStatus,
} from "@element-hq/web-shared-components";
import { type MouseEvent } from "react";

import { _t } from "../../../../languageHandler";
import { getUserNameColorClass } from "../../../../utils/FormattingUtils";

/**
 * Information about a member for disambiguation purposes.
 */
export interface MemberInfo {
    /**
     * The user's Matrix ID.
     */
    userId: string;
    /**
     * The room ID context for disambiguation.
     */
    roomId: string;
    /**
     * The raw display name of the user, if available.
     */
    rawDisplayName?: string;
    /**
     * Whether the user is set to have disambiguation name.
     */
    disambiguate: boolean;
}

/**
 * Props for the DisambiguatedProfileViewModel.
 */
export interface DisambiguatedProfileViewModelProps {
    /**
     * The member information for disambiguation.
     */
    member?: MemberInfo | null;
    /**
     * The user's present status.
     */
    userStatus?: UserStatus;
    /**
     * The fallback name to use if the member's display name is not available.
     */
    fallbackName: string;
    /**
     * Whether to apply color styling to the display name.
     */
    colored?: boolean;
    /**
     * Lattice: the colour of the member's highest coloured role, which replaces the colour derived
     * from their user ID. Undefined where no role gives them one.
     */
    roleColour?: RoleColour;
    /**
     * Whether to emphasize the display name.
     */
    emphasizeDisplayName?: boolean;
    /**
     * Whether to show a tooltip with additional information.
     */
    withTooltip?: boolean;

    /**
     * Optional click handler for the profile.
     */
    onClick?: DisambiguatedProfileViewActions["onClick"];
}

/**
 * ViewModel for the disambiguated profile, providing the current state of the component.
 * It computes pre-rendered values for the View including color classes, display identifiers, and tooltips.
 */
export class DisambiguatedProfileViewModel
    extends BaseViewModel<DisambiguatedProfileViewSnapshot, DisambiguatedProfileViewModelProps>
    implements DisambiguatedProfileViewModelInterface
{
    private static readonly computeSnapshot = (
        props: DisambiguatedProfileViewModelProps,
    ): DisambiguatedProfileViewSnapshot => {
        const { member, fallbackName, colored, roleColour, emphasizeDisplayName, withTooltip, userStatus } = props;

        // Compute display name
        const displayName = member?.rawDisplayName || fallbackName;
        const mxid = member?.userId;

        // Compute color class if coloring is enabled; a role's colour takes the place of the class
        let colorClass: string | undefined;
        if (colored && mxid && !roleColour) {
            colorClass = getUserNameColorClass(mxid);
        }

        // Compute display identifier for disambiguation
        let displayIdentifier: string | undefined;
        let title: string | undefined;

        if (mxid) {
            // Only show identifier if disambiguation is needed
            if (member?.disambiguate) {
                displayIdentifier = mxid;
            }

            // Compute tooltip title if enabled
            if (withTooltip) {
                title = _t("timeline|disambiguated_profile", {
                    displayName,
                    matrixId: mxid,
                });
            }
        }

        return {
            displayName,
            colorClass,
            ...(roleColour ? { roleColour } : {}),
            displayIdentifier,
            title,
            emphasizeDisplayName,
            userStatus,
        };
    };

    public constructor(props: DisambiguatedProfileViewModelProps) {
        super(props, DisambiguatedProfileViewModel.computeSnapshot(props));
        this.snapshot.merge({
            userStatus: props.userStatus,
        });
    }

    public setMember(fallbackName: string, member?: MemberInfo | null): void {
        this.props.member = member;
        this.props.fallbackName = fallbackName;

        this.snapshot.set(DisambiguatedProfileViewModel.computeSnapshot(this.props));
    }

    /** Lattice: sets the colour the member's roles give them, or undefined for none. */
    public setRoleColour(roleColour?: RoleColour): void {
        this.props.roleColour = roleColour;
        this.snapshot.merge({
            roleColour,
            colorClass:
                this.props.colored && this.props.member?.userId && !roleColour
                    ? getUserNameColorClass(this.props.member.userId)
                    : undefined,
        });
    }

    public setUserStatus(userStatus?: UserStatus): void {
        this.props.userStatus = userStatus;
        this.snapshot.merge({
            userStatus,
        });
    }

    public onClick = (evt: MouseEvent<HTMLDivElement>): void => {
        this.props.onClick?.(evt);
    };
}

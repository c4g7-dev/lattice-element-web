/*
 * Copyright 2026 InterCom contributors
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import React, { type JSX, type ReactNode, useId } from "react";
import { CheckboxInput, ContextMenu, MenuItem, MenuTitle, Text } from "@vector-im/compound-web";

import { type ViewModel, useViewModel } from "../../core/viewmodel";
import { useI18n } from "../../core/i18n/i18nContext";
import { type RoleColour } from "../RoleColour";
import { type RoleChip, RoleChips, RoleDot } from "../RoleChips";
import styles from "./MemberRolesView.module.css";

/** One role offered to a member, with whether they have it. */
export interface MemberRoleOption {
    id: string;
    name: string;
    colour?: RoleColour;
    /** Whether the member has the role, or is about to (while the change is on its way) */
    assigned: boolean;
    /** Whether a change of this role is on its way to the server */
    pending: boolean;
}

export interface MemberRolesViewSnapshot {
    /** The member's name, for the menu's title */
    memberName: string;
    /** The member's roles in rank order, as chips */
    chips: RoleChip[];
    /** Whether the user may give roles to the member and take them away */
    canAssign: boolean;
    /** Every role in rank order, where the user may assign them; empty otherwise */
    options: MemberRoleOption[];
    /** Whether the last change failed */
    failed: boolean;
}

export interface MemberRolesViewActions {
    /** Gives the member the role, or takes it away */
    setRole: (roleId: string, assigned: boolean) => void;
}

/** The view model of a member's roles. */
export type MemberRolesViewModel = ViewModel<MemberRolesViewSnapshot, MemberRolesViewActions>;

interface Props {
    vm: MemberRolesViewModel;
}

/** A member's roles as chips, under their name in their info panel. */
export function MemberRoleChipsView({ vm }: Readonly<Props>): JSX.Element | null {
    const { chips } = useViewModel(vm);
    return <RoleChips roles={chips} className={styles.chips} />;
}

/**
 * The Roles section of a member's info panel: a checkbox per role, for users who may give roles.
 * Nothing is drawn for others, nor where no roles apply.
 */
export function MemberRolesView({ vm }: Readonly<Props>): JSX.Element | null {
    const { translate: _t } = useI18n();
    const { canAssign, options, failed } = useViewModel(vm);
    const headingId = useId();
    if (!canAssign || options.length === 0) return null;
    return (
        <section className={styles.section} aria-labelledby={headingId}>
            <Text as="h2" size="sm" weight="semibold" id={headingId} className={styles.heading}>
                {_t("intercom|roles|section_title")}
            </Text>
            <ul className={styles.list}>
                {options.map((option) => (
                    <li key={option.id}>
                        <label className={styles.row}>
                            <CheckboxInput
                                checked={option.assigned}
                                disabled={option.pending}
                                onChange={(e) => vm.setRole(option.id, e.currentTarget.checked)}
                            />
                            <RoleDot colour={option.colour} />
                            <span className={styles.name}>{option.name}</span>
                        </label>
                    </li>
                ))}
            </ul>
            {failed && (
                <Text size="sm" className={styles.error} role="alert">
                    {_t("intercom|roles|assign_failed")}
                </Text>
            )}
        </section>
    );
}

/** The roles as checkbox items of a menu, under a "Roles" title. */
export function MemberRolesMenuItems({ vm }: Readonly<Props>): JSX.Element {
    const { translate: _t } = useI18n();
    const { options } = useViewModel(vm);
    return (
        <>
            <MenuTitle title={_t("intercom|roles|section_title")} />
            {options.map((option) => (
                <MenuItem
                    key={option.id}
                    as="button"
                    role="menuitemcheckbox"
                    aria-checked={option.assigned}
                    label={option.name}
                    hideChevron
                    disabled={option.pending}
                    Icon={
                        <span className={styles.menuDot}>
                            <RoleDot colour={option.colour} />
                        </span>
                    }
                    onSelect={(e) => {
                        // Several roles may be given in one go, so the menu stays open
                        e.preventDefault();
                        vm.setRole(option.id, !option.assigned);
                    }}
                >
                    <CheckboxInput
                        aria-hidden
                        tabIndex={-1}
                        checked={option.assigned}
                        disabled={option.pending}
                        onChange={() => {}}
                        className={styles.menuCheckbox}
                    />
                </MenuItem>
            ))}
        </>
    );
}

interface MemberRolesContextMenuProps extends Props {
    /** The member's row; right-clicking or long-pressing it opens the menu */
    children: ReactNode;
}

/**
 * The context menu of a member in the member list, with a checkbox per role. Only for users who
 * may give roles, and only where roles apply; otherwise the row is left as it is.
 */
export function MemberRolesContextMenu({ vm, children }: Readonly<MemberRolesContextMenuProps>): JSX.Element {
    const { canAssign, options, memberName } = useViewModel(vm);
    if (!canAssign || options.length === 0) return <>{children}</>;
    return (
        <ContextMenu
            title={memberName}
            showTitle={false}
            // The same checkboxes are in the member's info panel
            hasAccessibleAlternative={true}
            trigger={<div className={styles.trigger}>{children}</div>}
        >
            <MemberRolesMenuItems vm={vm} />
        </ContextMenu>
    );
}

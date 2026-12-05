/*
 * Copyright 2026 InterCom contributors
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import React, { type DragEvent, type JSX, type KeyboardEvent, useState } from "react";
import classNames from "classnames";
import { Button, CheckboxInput, IconButton, Text } from "@vector-im/compound-web";
import {
    DeleteIcon,
    DragListIcon,
    EditIcon,
    PlusIcon,
    UserProfileIcon,
} from "@vector-im/compound-design-tokens/assets/web/icons";

import { type ViewModel, useViewModel } from "../../core/viewmodel";
import { useI18n } from "../../core/i18n/i18nContext";
import { type RoleColour, roleColourProps } from "../RoleColour";
import { RoleDot } from "../RoleChips";
import { type RenderIntercomAvatar } from "../IntercomAvatar/IntercomAvatar";
import { RoleEditor } from "./RoleEditor";
import { DeleteConfirmation } from "./DeleteConfirmation";
import styles from "./RolesSettingsView.module.css";

/** A role in the list of the settings. */
export interface RoleRow {
    id: string;
    name: string;
    /** The role's colour as drawn, or undefined for none */
    colour?: RoleColour;
    /** Whether the role is shown as its own group in the member list */
    hoist: boolean;
    /** How many members have the role */
    memberCount: number;
}

/** A member, in the list of a role's members or among those that can be added. */
export interface RoleMemberEntry {
    userId: string;
    name: string;
    /** HTTP URL of their picture, if there is one */
    avatarUrl?: string;
}

/** Why the name in the editor cannot be saved. */
export type RoleNameProblem = "empty" | "too_long";

/** The role being created or edited. */
export interface RoleEditorState {
    /** The role being edited, or undefined while a new one is made */
    roleId?: string;
    name: string;
    nameProblem?: RoleNameProblem;
    /** The chosen colour, `#rrggbb` in lower case, or undefined for no colour */
    colour?: string;
    /** The chosen colour as it is drawn */
    colourShown?: RoleColour;
    /** What is typed in the field of a colour of one's own */
    customHex: string;
    /** Whether that is not a colour */
    customHexInvalid: boolean;
    hoist: boolean;
    /** Who has the role (an existing one), by name */
    members: RoleMemberEntry[];
    /** What is typed in the search for members to add */
    memberSearch: string;
    /** The members the search finds that do not have the role yet */
    candidates: RoleMemberEntry[];
    /** Whether the role can be saved as it is: a name of 1 to 32 characters and a colour or none */
    canSave: boolean;
}

/** A role about to be deleted, waiting for the user to confirm. */
export interface RoleDeleteState {
    id: string;
    name: string;
    memberCount: number;
}

export interface RolesSettingsViewSnapshot {
    /** The roles in rank order, the highest first */
    roles: RoleRow[];
    /** Whether the user may give roles to members and take them away */
    canAssign: boolean;
    /** The colours offered for a role, `#rrggbb` */
    palette: string[];
    /** Whether a change is on its way to the server */
    busy: boolean;
    /** Whether the last change failed */
    failed: boolean;
    /** The role being created or edited, if any */
    editor?: RoleEditorState;
    /** The role waiting to be deleted, if any */
    deleting?: RoleDeleteState;
}

export interface RolesSettingsViewActions {
    /** Opens the editor for a new role */
    createRole: () => void;
    /** Opens the editor for a role */
    editRole: (roleId: string) => void;
    /** Closes the editor without saving */
    closeEditor: () => void;
    setName: (name: string) => void;
    /** Picks a colour, `#rrggbb`, or undefined for no colour */
    setColour: (colour: string | undefined) => void;
    /** Takes what is typed in the field of a colour of one's own */
    setCustomHex: (text: string) => void;
    setHoist: (hoist: boolean) => void;
    /** Saves the role in the editor */
    saveRole: () => void;
    /** Shows a role as its own group in the member list, or not, from the list */
    setRoleHoist: (roleId: string, hoist: boolean) => void;
    /** Moves a role to `index` in the rank order, 0 being the highest */
    moveRole: (roleId: string, index: number) => void;
    /** Asks whether to delete a role */
    askDeleteRole: (roleId: string) => void;
    confirmDeleteRole: () => void;
    cancelDeleteRole: () => void;
    setMemberSearch: (search: string) => void;
    /** Gives the role in the editor to a member */
    addMember: (userId: string) => void;
    /** Takes the role in the editor from a member */
    removeMember: (userId: string) => void;
}

/** The view model of the Roles settings. */
export type RolesSettingsViewModel = ViewModel<RolesSettingsViewSnapshot, RolesSettingsViewActions>;

interface RolesSettingsViewProps {
    vm: RolesSettingsViewModel;
    /** Draws the members' avatars; without it Compound's avatar is used */
    renderAvatar?: RenderIntercomAvatar;
}

/**
 * The Roles settings of a space (or of a room that belongs to no space): the roles in rank
 * order, to reorder by dragging or with the arrow keys, each with its colour, its name, whether
 * it is displayed separately and how many members have it; and the editor of a role, with its
 * name, colour, display and members.
 */
export function RolesSettingsView({ vm, renderAvatar }: Readonly<RolesSettingsViewProps>): JSX.Element {
    const { editor } = useViewModel(vm);
    return editor ? <RoleEditor vm={vm} renderAvatar={renderAvatar} /> : <RoleList vm={vm} />;
}

/** Where a dragged role would land: before or after the row under the pointer. */
interface DropTarget {
    roleId: string;
    after: boolean;
}

function RoleList({ vm }: Readonly<{ vm: RolesSettingsViewModel }>): JSX.Element {
    const { translate: _t } = useI18n();
    const { roles, busy, failed, deleting } = useViewModel(vm);
    const [dragged, setDragged] = useState<string | null>(null);
    const [dropTarget, setDropTarget] = useState<DropTarget | null>(null);

    const onHandleKeyDown = (e: KeyboardEvent, roleId: string, index: number): void => {
        if (e.key === "ArrowUp" && index > 0) {
            e.preventDefault();
            vm.moveRole(roleId, index - 1);
        } else if (e.key === "ArrowDown" && index < roles.length - 1) {
            e.preventDefault();
            vm.moveRole(roleId, index + 1);
        }
    };

    const onDragOver = (e: DragEvent<HTMLLIElement>, roleId: string): void => {
        if (!dragged) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
        const box = e.currentTarget.getBoundingClientRect();
        const after = e.clientY > box.top + box.height / 2;
        if (dropTarget?.roleId !== roleId || dropTarget.after !== after) setDropTarget({ roleId, after });
    };

    const onDrop = (e: DragEvent<HTMLLIElement>): void => {
        e.preventDefault();
        if (dragged && dropTarget) {
            const from = roles.findIndex((role) => role.id === dragged);
            let to = roles.findIndex((role) => role.id === dropTarget.roleId) + (dropTarget.after ? 1 : 0);
            // Taking the role out of the list first moves the place below it up by one
            if (from < to) to -= 1;
            if (from !== to) vm.moveRole(dragged, to);
        }
        setDragged(null);
        setDropTarget(null);
    };

    return (
        <div className={styles.root}>
            <div className={styles.toolbar}>
                <Text size="sm" className={styles.description}>
                    {_t("intercom|roles|settings|description")}
                </Text>
                <Button kind="primary" size="md" Icon={PlusIcon} onClick={vm.createRole} disabled={busy}>
                    {_t("intercom|roles|settings|create")}
                </Button>
            </div>
            {failed && (
                <Text size="sm" className={styles.error} role="alert">
                    {_t("intercom|roles|settings|save_failed")}
                </Text>
            )}
            {roles.length === 0 ? (
                <Text size="md" className={styles.empty}>
                    {_t("intercom|roles|settings|empty")}
                </Text>
            ) : (
                <ol className={styles.list} aria-label={_t("intercom|roles|section_title")}>
                    {roles.map((role, index) => {
                        const nameColouring = roleColourProps(role.colour, "text");
                        return (
                            <li
                                key={role.id}
                                className={classNames(styles.row, {
                                    [styles.dragging]: dragged === role.id,
                                    [styles.dropBefore]: dropTarget?.roleId === role.id && !dropTarget.after,
                                    [styles.dropAfter]: dropTarget?.roleId === role.id && dropTarget.after,
                                })}
                                draggable
                                onDragStart={(e) => {
                                    e.dataTransfer.effectAllowed = "move";
                                    e.dataTransfer.setData("text/plain", role.name);
                                    setDragged(role.id);
                                }}
                                onDragOver={(e) => onDragOver(e, role.id)}
                                onDrop={onDrop}
                                onDragEnd={() => {
                                    setDragged(null);
                                    setDropTarget(null);
                                }}
                            >
                                <div className={styles.rowMain}>
                                    <button
                                        type="button"
                                        className={styles.handle}
                                        aria-label={_t("intercom|roles|settings|move_label", { name: role.name })}
                                        onKeyDown={(e) => onHandleKeyDown(e, role.id, index)}
                                    >
                                        <DragListIcon width={20} height={20} aria-hidden />
                                    </button>
                                    <RoleDot colour={role.colour} className={styles.rowDot} />
                                    <button
                                        type="button"
                                        className={classNames(styles.rowName, nameColouring?.className)}
                                        style={nameColouring?.style}
                                        onClick={() => vm.editRole(role.id)}
                                    >
                                        {role.name}
                                    </button>
                                    <label className={styles.hoist}>
                                        <CheckboxInput
                                            checked={role.hoist}
                                            disabled={busy}
                                            onChange={(e) => vm.setRoleHoist(role.id, e.currentTarget.checked)}
                                        />
                                        <span>{_t("intercom|roles|settings|display_separately")}</span>
                                    </label>
                                    <span
                                        className={styles.count}
                                        title={_t("intercom|roles|settings|member_count", { count: role.memberCount })}
                                    >
                                        <UserProfileIcon width={16} height={16} aria-hidden />
                                        <span aria-hidden>{role.memberCount}</span>
                                        <span className={styles.visuallyHidden}>
                                            {_t("intercom|roles|settings|member_count", { count: role.memberCount })}
                                        </span>
                                    </span>
                                    <IconButton
                                        size="28px"
                                        tooltip={_t("intercom|roles|settings|edit_label", { name: role.name })}
                                        onClick={() => vm.editRole(role.id)}
                                    >
                                        <EditIcon />
                                    </IconButton>
                                    <IconButton
                                        size="28px"
                                        kind="secondary"
                                        tooltip={_t("intercom|roles|settings|delete_label", { name: role.name })}
                                        onClick={() => vm.askDeleteRole(role.id)}
                                        disabled={busy}
                                    >
                                        <DeleteIcon />
                                    </IconButton>
                                </div>
                                {deleting?.id === role.id && <DeleteConfirmation vm={vm} />}
                            </li>
                        );
                    })}
                </ol>
            )}
        </div>
    );
}

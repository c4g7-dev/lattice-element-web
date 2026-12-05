/*
 * Copyright 2026 InterCom contributors
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import React, { type JSX, useId } from "react";
import classNames from "classnames";
import { Button, Form, IconButton, Search, Text, ToggleInput } from "@vector-im/compound-web";
import { CheckIcon, ChevronLeftIcon, CloseIcon } from "@vector-im/compound-design-tokens/assets/web/icons";

import { useViewModel } from "../../core/viewmodel";
import { useI18n } from "../../core/i18n/i18nContext";
import { roleColourProps } from "../RoleColour";
import { RoleDot } from "../RoleChips";
import { type RenderIntercomAvatar, renderIntercomAvatar } from "../IntercomAvatar/IntercomAvatar";
import type { RoleMemberEntry, RolesSettingsViewModel } from "./RolesSettingsView";
import { DeleteConfirmation } from "./DeleteConfirmation";
import styles from "./RolesSettingsView.module.css";

interface RoleEditorProps {
    vm: RolesSettingsViewModel;
    renderAvatar?: RenderIntercomAvatar;
}

/**
 * The editor of a role: its name, its colour (one of the palette, one of one's own or none),
 * whether it is displayed separately, and for a role that exists already, its members.
 */
export function RoleEditor({ vm, renderAvatar }: Readonly<RoleEditorProps>): JSX.Element | null {
    const { translate: _t } = useI18n();
    const { editor, palette, busy, failed, canAssign, deleting } = useViewModel(vm);
    const nameId = useId();
    const nameProblemId = useId();
    const customId = useId();
    const customProblemId = useId();
    const hoistId = useId();
    const colourLabelId = useId();
    if (!editor) return null;

    const isNew = editor.roleId === undefined;
    const preview = roleColourProps(editor.colourShown, "text");
    const nameProblem =
        editor.nameProblem === "empty"
            ? _t("intercom|roles|settings|name_empty")
            : editor.nameProblem === "too_long"
              ? _t("intercom|roles|settings|name_too_long")
              : undefined;

    return (
        <div className={styles.root}>
            <div className={styles.editorHeader}>
                <Button kind="tertiary" size="md" Icon={ChevronLeftIcon} onClick={vm.closeEditor}>
                    {_t("intercom|roles|section_title")}
                </Button>
                <Text as="h3" size="lg" weight="semibold" className={styles.editorTitle}>
                    {isNew ? _t("intercom|roles|settings|new_title") : _t("intercom|roles|settings|edit_title")}
                </Text>
            </div>

            <form
                className={styles.form}
                onSubmit={(e) => {
                    e.preventDefault();
                    vm.saveRole();
                }}
            >
                <div className={styles.field}>
                    <label htmlFor={nameId} className={styles.label}>
                        {_t("intercom|roles|settings|name_label")}
                    </label>
                    <input
                        id={nameId}
                        className={classNames(styles.input, { [styles.invalid]: nameProblem })}
                        value={editor.name}
                        maxLength={64}
                        autoFocus={isNew}
                        aria-invalid={!!nameProblem}
                        aria-describedby={nameProblem ? nameProblemId : undefined}
                        onChange={(e) => vm.setName(e.currentTarget.value)}
                    />
                    {nameProblem && (
                        <Text size="sm" id={nameProblemId} className={styles.error}>
                            {nameProblem}
                        </Text>
                    )}
                </div>

                <div className={styles.field} role="group" aria-labelledby={colourLabelId}>
                    <span id={colourLabelId} className={styles.label}>
                        {_t("intercom|roles|settings|colour_label")}
                    </span>
                    <div className={styles.swatches}>
                        <button
                            type="button"
                            className={classNames(styles.swatch, styles.noColourSwatch, {
                                [styles.chosen]: editor.colour === undefined,
                            })}
                            aria-pressed={editor.colour === undefined}
                            title={_t("intercom|roles|settings|no_colour")}
                            aria-label={_t("intercom|roles|settings|no_colour")}
                            onClick={() => vm.setColour(undefined)}
                        />
                        {palette.map((hex) => (
                            <button
                                key={hex}
                                type="button"
                                className={classNames(styles.swatch, { [styles.chosen]: editor.colour === hex })}
                                style={{ backgroundColor: hex }}
                                aria-pressed={editor.colour === hex}
                                title={hex}
                                aria-label={hex}
                                onClick={() => vm.setColour(hex)}
                            >
                                {editor.colour === hex && <CheckIcon width={16} height={16} aria-hidden />}
                            </button>
                        ))}
                    </div>
                    <div className={styles.custom}>
                        <input
                            type="color"
                            className={styles.colourPicker}
                            value={editor.colour ?? "#6875f5"}
                            aria-label={_t("intercom|roles|settings|custom_colour")}
                            onChange={(e) => vm.setColour(e.currentTarget.value)}
                        />
                        <label htmlFor={customId} className={styles.customLabel}>
                            {_t("intercom|roles|settings|custom_colour")}
                        </label>
                        <input
                            id={customId}
                            className={classNames(styles.input, styles.hexInput, {
                                [styles.invalid]: editor.customHexInvalid,
                            })}
                            value={editor.customHex}
                            placeholder="#6875f5"
                            maxLength={7}
                            spellCheck={false}
                            aria-invalid={editor.customHexInvalid}
                            aria-describedby={editor.customHexInvalid ? customProblemId : undefined}
                            onChange={(e) => vm.setCustomHex(e.currentTarget.value)}
                        />
                    </div>
                    {editor.customHexInvalid && (
                        <Text size="sm" id={customProblemId} className={styles.error}>
                            {_t("intercom|roles|settings|custom_invalid")}
                        </Text>
                    )}
                </div>

                <div className={styles.toggleRow}>
                    <div className={styles.toggleText}>
                        <label htmlFor={hoistId} className={styles.label}>
                            {_t("intercom|roles|settings|display_separately")}
                        </label>
                        <Text size="sm" className={styles.description}>
                            {_t("intercom|roles|settings|display_separately_description")}
                        </Text>
                    </div>
                    <ToggleInput
                        id={hoistId}
                        checked={editor.hoist}
                        onChange={(e) => vm.setHoist(e.currentTarget.checked)}
                    />
                </div>

                <div className={styles.preview} aria-hidden>
                    <RoleDot colour={editor.colourShown} />
                    <span className={classNames(styles.previewName, preview?.className)} style={preview?.style}>
                        {editor.name.trim() || _t("intercom|roles|settings|new_title")}
                    </span>
                </div>

                {failed && (
                    <Text size="sm" className={styles.error} role="alert">
                        {_t("intercom|roles|settings|save_failed")}
                    </Text>
                )}

                <div className={styles.buttons}>
                    <Button kind="primary" size="md" type="submit" disabled={busy || !editor.canSave}>
                        {isNew ? _t("intercom|roles|settings|create") : _t("action|save")}
                    </Button>
                    <Button kind="secondary" size="md" type="button" onClick={vm.closeEditor}>
                        {_t("action|cancel")}
                    </Button>
                    {!isNew && (
                        <Button
                            kind="tertiary"
                            destructive
                            size="md"
                            type="button"
                            className={styles.deleteButton}
                            onClick={() => vm.askDeleteRole(editor.roleId!)}
                            disabled={busy}
                        >
                            {_t("intercom|roles|settings|delete_role")}
                        </Button>
                    )}
                </div>
                {deleting && <DeleteConfirmation vm={vm} />}
            </form>

            {!isNew && (
                <RoleMembers
                    members={editor.members}
                    candidates={editor.candidates}
                    search={editor.memberSearch}
                    canAssign={canAssign}
                    busy={busy}
                    vm={vm}
                    renderAvatar={renderAvatar}
                />
            )}
        </div>
    );
}

interface RoleMembersProps {
    members: RoleMemberEntry[];
    candidates: RoleMemberEntry[];
    search: string;
    canAssign: boolean;
    busy: boolean;
    vm: RolesSettingsViewModel;
    renderAvatar?: RenderIntercomAvatar;
}

/** Who has the role, each with a button that takes it away, and a search to give it to more. */
function RoleMembers({
    members,
    candidates,
    search,
    canAssign,
    busy,
    vm,
    renderAvatar,
}: Readonly<RoleMembersProps>): JSX.Element {
    const { translate: _t } = useI18n();
    const headingId = useId();
    return (
        <section className={styles.members} aria-labelledby={headingId}>
            <Text as="h4" size="md" weight="semibold" id={headingId}>
                {_t("intercom|roles|settings|members_title", { count: members.length })}
            </Text>
            {members.length === 0 ? (
                <Text size="sm" className={styles.description}>
                    {_t("intercom|roles|settings|members_empty")}
                </Text>
            ) : (
                <ul className={styles.memberList}>
                    {members.map((member) => (
                        <MemberRow key={member.userId} member={member} renderAvatar={renderAvatar}>
                            {canAssign && (
                                <IconButton
                                    size="28px"
                                    kind="secondary"
                                    tooltip={_t("intercom|roles|settings|remove_member", { name: member.name })}
                                    disabled={busy}
                                    onClick={() => vm.removeMember(member.userId)}
                                >
                                    <CloseIcon />
                                </IconButton>
                            )}
                        </MemberRow>
                    ))}
                </ul>
            )}
            {canAssign && (
                <div className={styles.addMembers}>
                    <Text as="h4" size="sm" weight="semibold" className={styles.description}>
                        {_t("intercom|roles|settings|add_members")}
                    </Text>
                    <Form.Root onSubmit={(e) => e.preventDefault()}>
                        <Search
                            name="lattice-role-member-search"
                            placeholder={_t("intercom|roles|settings|search_placeholder")}
                            value={search}
                            onChange={(e) => vm.setMemberSearch(e.currentTarget.value)}
                        />
                    </Form.Root>
                    {search.trim() !== "" && candidates.length === 0 && (
                        <Text size="sm" className={styles.description}>
                            {_t("intercom|roles|settings|no_matches")}
                        </Text>
                    )}
                    {candidates.length > 0 && (
                        <ul className={styles.memberList} aria-label={_t("intercom|roles|settings|add_members")}>
                            {candidates.map((member) => (
                                <MemberRow key={member.userId} member={member} renderAvatar={renderAvatar}>
                                    <Button
                                        kind="secondary"
                                        size="md"
                                        className={styles.addButton}
                                        disabled={busy}
                                        onClick={() => vm.addMember(member.userId)}
                                    >
                                        {_t("intercom|roles|settings|add")}
                                    </Button>
                                </MemberRow>
                            ))}
                        </ul>
                    )}
                </div>
            )}
        </section>
    );
}

function MemberRow({
    member,
    renderAvatar,
    children,
}: Readonly<{
    member: RoleMemberEntry;
    renderAvatar?: RenderIntercomAvatar;
    children?: React.ReactNode;
}>): JSX.Element {
    return (
        <li className={styles.memberRow}>
            {renderIntercomAvatar(
                { id: member.userId, name: member.name, url: member.avatarUrl, size: "28px" },
                renderAvatar,
            )}
            <span className={styles.memberText}>
                <span className={styles.memberName}>{member.name}</span>
                <span className={styles.memberId}>{member.userId}</span>
            </span>
            {children}
        </li>
    );
}

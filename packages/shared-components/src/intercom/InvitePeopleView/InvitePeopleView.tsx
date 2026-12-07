/*
 * Copyright 2026 InterCom contributors
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import React, { type JSX, useId } from "react";
import { Button, Dropdown, InlineSpinner, Text } from "@vector-im/compound-web";
import SearchIcon from "@vector-im/compound-design-tokens/assets/web/icons/search";
import CheckIcon from "@vector-im/compound-design-tokens/assets/web/icons/check";

import styles from "./InvitePeopleView.module.css";
import { type ViewModel, useViewModel } from "../../core/viewmodel";
import { useI18n } from "../../core/i18n/i18nContext";
import {
    INVITE_EXPIRY_CHOICES,
    INVITE_MAX_USES_CHOICES,
    type InviteErrorKind,
    type InviteRemainingTime,
    expiryChoiceText,
    inviteErrorText,
    linkLifetimeText,
    maxUsesChoiceText,
} from "../InviteLinkText";

/**
 * What the dialog offers, which depends on the space and the server:
 * - loading: the link is being found or made;
 * - link: an invite link of Lattice Server's invite service;
 * - turn_on: the service is there but its helper account is not in the space, and the user may
 *   bring it in;
 * - ask_admin: the same, for a user who may not;
 * - address: no service, a public space: its address;
 * - create_address: no service, a public space without an address;
 * - private: no service, a space that is not public;
 * - failed: the service did not answer (see `error`), with a retry.
 */
export type InvitePeopleMode =
    | "loading"
    | "link"
    | "turn_on"
    | "ask_admin"
    | "address"
    | "create_address"
    | "private"
    | "failed";

/** An invite link as the dialog shows it. */
export interface InvitePeopleLink {
    url: string;
    /** Time left until it expires; null when it never does */
    remaining: InviteRemainingTime | null;
    /** How many times it can be used; null for no limit */
    maxUses: number | null;
}

export interface InvitePeopleViewSnapshot {
    /** The space's name, for the sentence of "Turn on invite links" */
    spaceName: string;
    /** Whether the user may invite people by name (Element's invite dialog) */
    canInviteByName: boolean;
    mode: InvitePeopleMode;
    /** The invite link, in the mode "link" */
    link?: InvitePeopleLink;
    /** A link is being made */
    linkBusy: boolean;
    /** The link (or the address, in the mode "address") was just copied */
    copied: boolean;
    /** "Edit invite link" is open */
    editing: boolean;
    /** The choices of "Edit invite link": seconds (0: never), uses (0: no limit) */
    expiresInS: number;
    maxUses: number;
    /** The space's address link (https://matrix.to/#/#alias:server), where it is public and has one */
    addressLink?: string;
    /** The address link was just copied, from "Copy the space's address instead" */
    addressCopied: boolean;
    /** In the mode "create_address": the new address's localpart, and the server after it */
    addressLocalpart: string;
    serverName: string;
    /** In the mode "create_address": whether the user may give the space an address */
    canCreateAddress: boolean;
    /** Something is being done: turning invite links on, creating the address */
    working: boolean;
    /** What went wrong last */
    error?: InviteErrorKind;
}

export interface InvitePeopleViewActions {
    /** Typing in the search field: opens Element's invite dialog with the text */
    onSearch: (text: string) => void;
    onCopy: () => void;
    onCopyAddress: () => void;
    onEdit: () => void;
    onCancelEdit: () => void;
    onExpiryChange: (seconds: number) => void;
    onMaxUsesChange: (uses: number) => void;
    /** Makes a new link with the choices of "Edit invite link" */
    onGenerate: () => void;
    onTurnOn: () => void;
    onAddressLocalpartChange: (localpart: string) => void;
    onCreateAddress: () => void;
    onRetry: () => void;
}

/** The view model of the "Invite people" dialog. */
export type InvitePeopleViewModel = ViewModel<InvitePeopleViewSnapshot, InvitePeopleViewActions>;

interface InvitePeopleViewProps {
    vm: InvitePeopleViewModel;
}

/**
 * The body of "Invite people", in the manner of Discord's: a search field that leads to Element's
 * invite dialog, then "Or send an invite link to a friend" with what the space and its server
 * allow: an invite link to copy (with when it expires, and "Edit invite link"), the button that
 * turns invite links on, the space's address, or a sentence saying why there is no link.
 */
export function InvitePeopleView({ vm }: Readonly<InvitePeopleViewProps>): JSX.Element {
    const { translate: _t } = useI18n();
    const snapshot = useViewModel(vm);
    const { canInviteByName, mode, error } = snapshot;
    const headingId = useId();

    let body: JSX.Element;
    switch (mode) {
        case "loading":
            body = (
                <div className={styles.loading} role="status">
                    <InlineSpinner />
                    <Text size="sm">{_t("intercom|invites|loading")}</Text>
                </div>
            );
            break;
        case "link":
            body = <LinkBody vm={vm} snapshot={snapshot} />;
            break;
        case "turn_on":
            body = (
                <>
                    <Text size="sm" className={styles.note}>
                        {_t("intercom|invites|turn_on_text", { spaceName: snapshot.spaceName })}
                    </Text>
                    <div className={styles.actions}>
                        <Button kind="primary" size="md" onClick={vm.onTurnOn} disabled={snapshot.working}>
                            {snapshot.working ? _t("intercom|invites|turning_on") : _t("intercom|invites|turn_on")}
                        </Button>
                        {snapshot.working && <InlineSpinner />}
                    </div>
                    <AddressAlternative vm={vm} snapshot={snapshot} />
                </>
            );
            break;
        case "ask_admin":
            body = (
                <>
                    <Text size="sm" className={styles.note}>
                        {_t("intercom|invites|ask_admin")}
                    </Text>
                    <AddressAlternative vm={vm} snapshot={snapshot} />
                </>
            );
            break;
        case "address":
            body = (
                <>
                    <CopyRow
                        url={snapshot.addressLink ?? ""}
                        label={_t("intercom|invites|address_label")}
                        copied={snapshot.copied}
                        onCopy={vm.onCopy}
                    />
                    <Text size="sm" className={styles.note}>
                        {_t("intercom|invites|address_note")}
                    </Text>
                </>
            );
            break;
        case "create_address":
            body = <CreateAddressBody vm={vm} snapshot={snapshot} />;
            break;
        case "private":
            body = (
                <Text size="sm" className={styles.note}>
                    {_t("intercom|invites|private_no_service")}
                </Text>
            );
            break;
        default:
            body = (
                <div className={styles.actions}>
                    <Button kind="secondary" size="md" onClick={vm.onRetry}>
                        {_t("action|retry")}
                    </Button>
                </div>
            );
    }

    return (
        <div className={styles.root} data-testid="lattice-invite-people">
            {canInviteByName && (
                // mx_no_textinput: Element's dialogs give a search input of their own a border, a margin
                // and padding (_common.pcss); this field draws one box around the icon and the input
                <label className={`${styles.search} mx_no_textinput`}>
                    <SearchIcon className={styles.searchIcon} aria-hidden />
                    <input
                        type="search"
                        className={styles.searchInput}
                        placeholder={_t("intercom|invites|search_placeholder")}
                        aria-label={_t("intercom|invites|search_placeholder")}
                        onChange={(e) => {
                            if (e.target.value) vm.onSearch(e.target.value);
                        }}
                    />
                </label>
            )}
            <section className={styles.section} aria-labelledby={headingId}>
                <Text as="h3" size="sm" weight="semibold" className={styles.heading} id={headingId}>
                    {mode === "address" || mode === "create_address"
                        ? _t("intercom|invites|address_heading")
                        : _t("intercom|invites|link_heading")}
                </Text>
                {body}
                {error && (
                    <Text size="sm" className={styles.error} role="alert">
                        {inviteErrorText(error, _t)}
                    </Text>
                )}
            </section>
        </div>
    );
}

interface PartProps {
    vm: InvitePeopleViewModel;
    snapshot: InvitePeopleViewSnapshot;
}

/** A read-only field with a link and Copy beside it. */
function CopyRow({
    url,
    label,
    copied,
    onCopy,
    busy,
}: {
    url: string;
    label: string;
    copied: boolean;
    onCopy: () => void;
    busy?: boolean;
}): JSX.Element {
    const { translate: _t } = useI18n();
    return (
        <div className={styles.linkRow} aria-busy={busy}>
            <input
                className={styles.linkField}
                readOnly
                value={url}
                aria-label={label}
                onFocus={(e) => e.target.select()}
                data-testid="lattice-invite-link"
            />
            <Button
                kind="primary"
                size="md"
                className={copied ? styles.copied : undefined}
                onClick={onCopy}
                disabled={busy || !url}
                Icon={copied ? CheckIcon : undefined}
            >
                {copied ? _t("intercom|invites|copied") : _t("intercom|invites|copy")}
            </Button>
        </div>
    );
}

/** The invite link, its lifetime and "Edit invite link". */
function LinkBody({ vm, snapshot }: Readonly<PartProps>): JSX.Element {
    const { translate: _t } = useI18n();
    const { link, linkBusy, copied, editing } = snapshot;
    return (
        <>
            <CopyRow
                url={link?.url ?? ""}
                label={_t("intercom|invites|link_label")}
                copied={copied}
                onCopy={vm.onCopy}
                busy={linkBusy}
            />
            {link && !editing && (
                <Text size="sm" className={styles.note}>
                    {linkLifetimeText(link.remaining, link.maxUses, _t)}{" "}
                    <button type="button" className={styles.textButton} onClick={vm.onEdit}>
                        {_t("intercom|invites|edit_link")}
                    </button>
                </Text>
            )}
            {editing && <LinkEditor vm={vm} snapshot={snapshot} />}
            {!editing && <AddressAlternative vm={vm} snapshot={snapshot} />}
        </>
    );
}

/** "Edit invite link": how long and how often, then a new link. */
function LinkEditor({ vm, snapshot }: Readonly<PartProps>): JSX.Element {
    const { translate: _t } = useI18n();
    return (
        <div className={styles.editor} data-testid="lattice-invite-editor">
            <Dropdown<number>
                className={styles.dropdown}
                label={_t("intercom|invites|expire_after")}
                values={[...INVITE_EXPIRY_CHOICES]}
                value={snapshot.expiresInS}
                onValueChange={vm.onExpiryChange}
                renderItem={(value) => expiryChoiceText(value ?? snapshot.expiresInS, _t)}
            />
            <Dropdown<number>
                className={styles.dropdown}
                label={_t("intercom|invites|max_uses")}
                values={[...INVITE_MAX_USES_CHOICES]}
                value={snapshot.maxUses}
                onValueChange={vm.onMaxUsesChange}
                renderItem={(value) => maxUsesChoiceText(value ?? snapshot.maxUses, _t)}
            />
            <div className={styles.editorButtons}>
                <Button kind="secondary" size="md" onClick={vm.onCancelEdit} disabled={snapshot.linkBusy}>
                    {_t("action|cancel")}
                </Button>
                <Button kind="primary" size="md" onClick={vm.onGenerate} disabled={snapshot.linkBusy}>
                    {_t("intercom|invites|generate")}
                </Button>
            </div>
        </div>
    );
}

/** "Copy the space's address instead", for a public space with an address. */
function AddressAlternative({ vm, snapshot }: Readonly<PartProps>): JSX.Element | null {
    const { translate: _t } = useI18n();
    if (!snapshot.addressLink) return null;
    return (
        <button type="button" className={styles.textButton} onClick={vm.onCopyAddress}>
            {snapshot.addressCopied ? _t("intercom|invites|address_copied") : _t("intercom|invites|address_instead")}
        </button>
    );
}

/** A public space without an address: give it one (`#name:server`), or ask an admin to. */
function CreateAddressBody({ vm, snapshot }: Readonly<PartProps>): JSX.Element {
    const { translate: _t } = useI18n();
    if (!snapshot.canCreateAddress) {
        return (
            <Text size="sm" className={styles.note}>
                {_t("intercom|invites|no_address_admin")}
            </Text>
        );
    }
    return (
        <form
            className={styles.createAddress}
            onSubmit={(e) => {
                e.preventDefault();
                vm.onCreateAddress();
            }}
        >
            <Text size="sm" className={styles.note}>
                {_t("intercom|invites|create_address_text")}
            </Text>
            <div className={styles.linkRow}>
                <span className={styles.alias}>
                    <span aria-hidden>#</span>
                    <input
                        className={styles.aliasInput}
                        value={snapshot.addressLocalpart}
                        aria-label={_t("intercom|invites|address_label")}
                        onChange={(e) => vm.onAddressLocalpartChange(e.target.value)}
                        disabled={snapshot.working}
                    />
                    <span aria-hidden>:{snapshot.serverName}</span>
                </span>
                <Button
                    kind="primary"
                    size="md"
                    type="submit"
                    disabled={snapshot.working || !snapshot.addressLocalpart}
                >
                    {_t("intercom|invites|create_address")}
                </Button>
            </div>
        </form>
    );
}

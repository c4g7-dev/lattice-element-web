/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import React, { type JSX, type ReactNode } from "react";
import { IconButton } from "@vector-im/compound-web";
import { type WelcomeEmojiPickerProps } from "@element-hq/web-shared-components";
import { ReactionIcon } from "@vector-im/compound-design-tokens/assets/web/icons";

import ContextMenu, { aboveLeftOf, useContextMenu } from "../../components/structures/ContextMenu";
import { EmojiPickerWithRecents } from "../../emojipicker/EmojiPickerWithRecents";

/** A button by an emoji field of the welcome screen's settings that opens the app's emoji picker. */
export function WelcomeEmojiButton({ label, onPick }: Readonly<WelcomeEmojiPickerProps>): JSX.Element {
    const [menuDisplayed, button, openMenu, closeMenu] = useContextMenu<HTMLButtonElement>();
    return (
        <>
            <IconButton ref={button} size="28px" tooltip={label} onClick={openMenu} aria-expanded={menuDisplayed}>
                <ReactionIcon />
            </IconButton>
            {menuDisplayed && button.current && (
                <ContextMenu
                    {...aboveLeftOf(button.current.getBoundingClientRect())}
                    onFinished={closeMenu}
                    managed={false}
                    focusLock
                >
                    <EmojiPickerWithRecents
                        onChoose={(unicode) => {
                            onPick(unicode);
                            return true;
                        }}
                        onFinished={closeMenu}
                    />
                </ContextMenu>
            )}
        </>
    );
}

/** Draws {@link WelcomeEmojiButton} for the welcome screen's settings. */
export const renderWelcomeEmojiButton = (props: WelcomeEmojiPickerProps): ReactNode => (
    <WelcomeEmojiButton {...props} />
);

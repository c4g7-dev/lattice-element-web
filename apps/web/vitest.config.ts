/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { fileURLToPath } from "node:url";
import { readFile } from "node:fs/promises";
import { defineProject } from "vitest/config";
import type { BrowserCommand } from "vitest/node";
import svgr from "vite-plugin-svgr";
import { playwright } from "@vitest/browser-playwright";
import { env, platform } from "node:process";
import postcss from "postcss";
import postcssScss from "postcss-scss";
import postcssSimpleVars from "postcss-simple-vars";
import postcssHexrgba from "postcss-hexrgba";
import postcssPresetEnv from "postcss-preset-env";
import postcssImport from "postcss-import";
import postcssMixins from "postcss-mixins";
import postcssNested from "postcss-nested";

import rootConfig from "../../vitest.config.ts";
import { getMinimumBrowserVersions } from "./supportedBrowsers.ts";

function resolve(specifier: string): string {
    return fileURLToPath(import.meta.resolve(specifier));
}

// Tests that need a real browser rather than the happy-dom environment used by
// `vitest.config.ts` — currently those which rasterise to a <canvas> and assert
// on the pixels, which needs a real 2D context and real font metrics.

// Screenshot baselines only mean anything where the rendering is pinned: the
// generic `sans-serif` the badges use resolves to a different typeface on each
// OS, so a macOS baseline would never match CI. We therefore only commit linux
// baselines, and only assert against them when running somewhere that renders
// the same way — CI, or the pinned container that `playwright-screenshots`
// starts (it sets PW_TEST_CONNECT_WS_ENDPOINT). Everywhere else the screenshot
// assertions skip; the rest of the suite still runs.
const wsEndpoint = env["PW_TEST_CONNECT_WS_ENDPOINT"];
const canCompareScreenshots = Boolean(wsEndpoint || env["CI"]);
const browserPlatform = canCompareScreenshots ? "linux" : platform;

/**
 * Lattice: the app's own style sheets (paths from apps/web), compiled as webpack.config.ts compiles
 * a .pcss file, for the browser tests that measure how the app lays itself out.
 */
const compileStyleSheets: BrowserCommand<[files: string[]]> = async (_context, files) => {
    const sheets = await Promise.all(
        files.map(async (file) => {
            const from = fileURLToPath(new URL(file, import.meta.url));
            const result = await postcss([
                postcssImport(),
                postcssMixins(),
                postcssSimpleVars(),
                postcssNested(),
                postcssHexrgba(),
                postcssPresetEnv({ stage: 3, browsers: "last 2 versions" }),
            ]).process(await readFile(from, "utf8"), { from, parser: postcssScss });
            return result.css;
        }),
    );
    return sheets.join("\n");
};

export default defineProject({
    // Matches the DefinePlugin values in webpack.config.ts
    define: {
        __MINIMUM_BROWSER_VERSIONS__: JSON.stringify(getMinimumBrowserVersions()),
    },
    resolve: {
        alias: [
            { find: "test-utils-rtl", replacement: resolve("./src/test/test-utils/vitest-matrix-react") },
            { find: "test-utils", replacement: resolve("./src/test/test-utils") },
            // Stub out workers as they do not play well under test
            {
                find: /.*workers\/(.+)Factory/,
                replacement: resolve("./__mocks__/workerFactoryMock.js"),
            },
            {
                find: /.*waveWorker\.min\.js$/,
                replacement: resolve("./__mocks__/empty.js"),
            },
            {
                find: /.*decoderWorker\.min\.js$/,
                replacement: resolve("./__mocks__/empty.js"),
            },
            {
                find: /.*decoderWorker\.min\.wasm$/,
                replacement: resolve("./__mocks__/empty.js"),
            },
            // Stub this out as we lack AudioWorkletProcessor in the test env
            {
                find: "./recorderWorkletFactory",
                replacement: resolve("./__mocks__/empty.js"),
            },
            // Stub out legacy modules so we don't need to build them first
            {
                find: "../modules.js",
                replacement: resolve("./__mocks__/empty.js"),
            },
        ],
    },
    test: {
        coverage: {
            exclude: ["src/**/*.stories.tsx"],
            provider: "v8",
            include: ["src/**/*.{ts,tsx}"],
            reporter: [["lcov", { projectRoot: "../../" }]],
        },
        reporters: rootConfig.test?.reporters,
        globals: false,
        environment: "node",
        pool: "threads",
        projects: [
            {
                extends: true,
                test: {
                    name: "unit",
                    include: ["src/**/*.test.{ts,tsx}"],
                    setupFiles: ["src/test/setupJsdomPolyfills.ts", "src/test/setupTests.ts"],
                    environmentOptions: {
                        happyDOM: {
                            url: "http://localhost/",
                            settings: {
                                navigation: {
                                    // Nothing is served at these URLs under test; an iframe's `src` is just an attribute.
                                    disableChildFrameNavigation: true,
                                },
                            },
                        },
                        jsdom: {
                            url: "http://localhost/",
                        },
                    },
                    snapshotSerializers: [
                        resolve("./src/test/react-use-id-serializer.ts"),
                        resolve("./src/test/css-module-class-serializer.ts"),
                    ],
                },
                plugins: [
                    svgr({
                        svgrOptions: {
                            ref: true,
                            svgProps: { "role": "presentation", "aria-hidden": "true" },
                            expandProps: "end",
                        },
                    }),
                ],
            },
            {
                extends: true,
                // Lattice: the dependencies of the app's own modules that PasteAndDrop.test.browser.tsx loads,
                // which Vite would otherwise find only while the tests run: it then bundles them and reloads
                // the page, which fails that test and others beside it on a fresh cache.
                optimizeDeps: {
                    include: [
                        "@vector-im/compound-design-tokens/assets/web/icons",
                        "@vector-im/compound-design-tokens/assets/web/icons/pop-out",
                        "await-lock",
                        "classnames",
                        "escape-html",
                        "events",
                        "filesize",
                        "html-entities",
                        "is-ip",
                        "katex",
                        "lodash",
                        "matrix-encrypt-attachment",
                        "matrix-js-sdk/src/crypto-api",
                        "matrix-js-sdk/src/logger",
                        "matrix-js-sdk/src/matrix",
                        "matrix-js-sdk/src/randomstring",
                        "matrix-js-sdk/src/sliding-sync",
                        "matrix-js-sdk/src/types",
                        "matrix-js-sdk/src/utils",
                        "matrix-js-sdk/src/webrtc/call",
                        "posthog-js",
                        "react-focus-lock",
                        "react/jsx-dev-runtime",
                        "rfc4648",
                        "sanitize-html",
                    ],
                },
                test: {
                    name: "browser",
                    include: ["src/**/*.test.browser.{ts,tsx}"],
                    browser: {
                        enabled: true,
                        headless: true,
                        viewport: { width: 960, height: 720 },
                        provider: playwright({
                            contextOptions: {
                                reducedMotion: "reduce",
                                colorScheme: "light",
                                deviceScaleFactor: 1,
                                viewport: { width: 960, height: 720 },
                            },
                            launchOptions: {
                                // Force consistent font rendering, as per packages/shared-components
                                args: [
                                    "--font-render-hinting=none",
                                    "--disable-font-subpixel-positioning",
                                    "--disable-lcd-text",
                                ],
                            },
                            connectOptions: wsEndpoint ? { wsEndpoint, exposeNetwork: "<loopback>" } : undefined,
                        }),
                        instances: [{ browser: "chromium" }],
                        commands: { compileStyleSheets },
                        expect: {
                            toMatchScreenshot: {
                                comparatorName: "pixelmatch",
                                comparatorOptions: {
                                    // Enough to absorb sub-pixel antialiasing noise, but far less
                                    // than a clipped or misplaced glyph moves.
                                    allowedMismatchedPixelRatio: 0.02,
                                },
                                // Baselines are grouped by platform, and only the linux ones are
                                // committed — see apps/web/.gitignore.
                                resolveScreenshotPath: ({
                                    root,
                                    testFileDirectory,
                                    screenshotDirectory,
                                    testFileName,
                                    arg,
                                    ext,
                                    browserName,
                                }) =>
                                    `${root}/${testFileDirectory}/${screenshotDirectory}/${browserPlatform}/${testFileName}/${arg}-${browserName}${ext}`,
                            },
                        },
                    },
                    provide: { canCompareScreenshots },
                },
            },
        ],
    },
});

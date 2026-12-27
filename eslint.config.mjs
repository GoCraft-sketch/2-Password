import js from "@eslint/js";
import globals from "globals";
import babelParser from "@babel/eslint-parser";

const sharedRules = {
    ...js.configs.recommended.rules,
    "no-unused-vars": [
        "error",
        {
            args: "after-used",
            argsIgnorePattern: "^_",
            caughtErrors: "none",
            varsIgnorePattern: "^_"
        }
    ],
    "no-console": "off",
    // YAML indentation checks in tests are clearer with literal spaces.
    "no-regex-spaces": "off"
};

// The TypeScript compiler checks undefined identifiers (no-undef) and unused
// locals/imports (noUnusedLocals) with full type information. Core ESLint's
// rules do not recognize type-only references and would report false positives.
const tsRules = {
    ...sharedRules,
    "no-undef": "off",
    "no-unused-vars": "off"
};

const tsLanguageOptions = {
    parser: babelParser,
    ecmaVersion: 2024,
    sourceType: "module",
    parserOptions: {
        requireConfigFile: false,
        babelOptions: {
            babelrc: false,
            configFile: false,
            parserOpts: {
                plugins: ["typescript"]
            }
        }
    }
};

export default [
    {
        ignores: [
            "node_modules/**",
            "dist/**",
            "dist-linux/**",
            "release/**",
            "_site/**",
            "artifacts/**",
            "website/app/**",
            "website/downloads/**",
            "assets/**",
            "winget-manifests/**",
            "src/wordlist.ts"
        ]
    },
    {
        files: ["main.ts", "preload.ts", "settings-store.ts", "application/**/*.ts", "electron/**/*.ts"],
        languageOptions: {
            ...tsLanguageOptions,
            globals: { ...globals.node }
        },
        rules: tsRules
    },
    {
        files: ["src/core.ts", "src/core/*.ts", "src/i18n.ts", "src/clipboard-policy.ts", "src/renderer.ts", "src/web.ts", "src/sw.ts"],
        languageOptions: {
            ...tsLanguageOptions,
            globals: {
                ...globals.browser,
                ...globals.serviceworker,
                module: "readonly",
                exports: "writable",
                require: "readonly"
            }
        },
        rules: tsRules
    },
    {
        files: ["scripts/**/*.mts", "build/**/*.mts", "tests/**/*.mts"],
        languageOptions: {
            ...tsLanguageOptions,
            globals: { ...globals.node }
        },
        rules: tsRules
    },
    {
        files: ["eslint.config.mjs"],
        languageOptions: {
            ecmaVersion: 2024,
            sourceType: "module",
            globals: { ...globals.node }
        },
        rules: sharedRules
    }
];

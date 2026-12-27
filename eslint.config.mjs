import js from "@eslint/js";
import globals from "globals";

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

export default [
    {
        ignores: [
            "node_modules/**",
            "dist/**",
            "release/**",
            "_site/**",
            "website/app/**",
            "website/downloads/**",
            "assets/**",
            "winget-manifests/**",
            "src/wordlist.js"
        ]
    },
    {
        files: ["main.js", "preload.js", "settings-store.js", "application/**/*.js", "electron/**/*.js"],
        languageOptions: {
            ecmaVersion: 2024,
            sourceType: "commonjs",
            globals: { ...globals.node }
        },
        rules: sharedRules
    },
    {
        files: ["src/core.js", "src/core/*.js"],
        languageOptions: {
            ecmaVersion: 2024,
            sourceType: "script",
            globals: {
                ...globals.browser,
                module: "readonly",
                exports: "writable",
                require: "readonly"
            }
        },
        rules: sharedRules
    },
    {
        files: ["src/i18n.js", "src/renderer.js", "src/clipboard-policy.js"],
        languageOptions: {
            ecmaVersion: 2024,
            sourceType: "script",
            globals: {
                ...globals.browser,
                module: "readonly",
                exports: "writable"
            }
        },
        rules: sharedRules
    },
    {
        files: ["scripts/**/*.mjs", "build/**/*.mjs", "tests/**/*.mjs", "eslint.config.mjs"],
        languageOptions: {
            ecmaVersion: 2024,
            sourceType: "module",
            globals: { ...globals.node }
        },
        rules: sharedRules
    },
    {
        files: ["website/**/*.js"],
        languageOptions: {
            ecmaVersion: 2024,
            sourceType: "script",
            globals: { ...globals.browser, ...globals.serviceworker }
        },
        rules: sharedRules
    }
];

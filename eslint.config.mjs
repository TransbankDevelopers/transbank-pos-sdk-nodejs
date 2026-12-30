import path from "node:path";
import js from "@eslint/js";
import { defineConfig } from "eslint/config";
import globals from "globals";
import tseslint from "typescript-eslint";
import jestPlugin from "eslint-plugin-jest";
import prettierRecommended from "eslint-plugin-prettier/recommended";
import layerImports from "./eslint-rules/layer-imports.cjs";
import layers from "./eslint-rules/layers.cjs";
import noComments from "./eslint-rules/no-comments.cjs";
import separatedBlockStatements from "./eslint-rules/separated-block-statements.cjs";

const sourceRoot = path.join(import.meta.dirname, "src");

const correctnessRules = {
    eqeqeq: "error",
    "no-var": "error",
    "no-empty": "error",
    "no-implicit-coercion": "error",
    "no-param-reassign": "error",
    "no-console": "error",
    "no-await-in-loop": "off",
    "preserve-caught-error": "error",
    "block-scoped-var": "error",
    "for-direction": "error",
    "no-constant-binary-expression": "error",
    "no-dupe-else-if": "error",
    "no-empty-static-block": "error",
    "no-nonoctal-decimal-escape": "error",
    "no-unassigned-vars": "error",
    "no-unexpected-multiline": "error",
    "no-unsafe-optional-chaining": "error",
    "no-unused-labels": "error",
    "no-unused-private-class-members": "error",
    "no-useless-concat": "error",
    "no-underscore-dangle": "error",
    "require-yield": "error",
    "lines-between-class-members": [
        "error",
        "always",
        { exceptAfterSingleLine: true }
    ]
};

const typedCorrectnessRules = {
    "@typescript-eslint/no-floating-promises": "error",
    "@typescript-eslint/no-misused-promises": "error",
    "@typescript-eslint/switch-exhaustiveness-check": "error",
    "@typescript-eslint/only-throw-error": "error",
    "@typescript-eslint/no-deprecated": "error",
    "@typescript-eslint/prefer-nullish-coalescing": "error",
    "@typescript-eslint/no-unsafe-enum-comparison": "error",
    "@typescript-eslint/no-misused-spread": "error",
    "@typescript-eslint/no-unnecessary-type-conversion": "error",
    "@typescript-eslint/no-unnecessary-boolean-literal-compare": "error",
    "@typescript-eslint/no-useless-empty-export": "error",
    "@typescript-eslint/require-array-sort-compare": "error",
    "@typescript-eslint/await-thenable": "error",
    "@typescript-eslint/no-array-delete": "error",
    "@typescript-eslint/no-base-to-string": "error",
    "@typescript-eslint/no-confusing-non-null-assertion": "error",
    "@typescript-eslint/no-duplicate-enum-values": "error",
    "@typescript-eslint/no-duplicate-type-constituents": "error",
    "@typescript-eslint/no-extra-non-null-assertion": "error",
    "@typescript-eslint/no-extraneous-class": "error",
    "@typescript-eslint/no-for-in-array": "error",
    "@typescript-eslint/no-implied-eval": "error",
    "@typescript-eslint/no-meaningless-void-operator": "error",
    "@typescript-eslint/no-misused-new": "error",
    "@typescript-eslint/no-non-null-asserted-nullish-coalescing": "error",
    "@typescript-eslint/no-non-null-asserted-optional-chain": "error",
    "@typescript-eslint/no-redundant-type-constituents": "error",
    "@typescript-eslint/no-this-alias": "error",
    "@typescript-eslint/no-unnecessary-parameter-property-assignment": "error",
    "@typescript-eslint/no-unnecessary-template-expression": "error",
    "@typescript-eslint/no-unnecessary-type-arguments": "error",
    "@typescript-eslint/no-unnecessary-type-constraint": "error",
    "@typescript-eslint/no-unnecessary-type-parameters": "error",
    "@typescript-eslint/no-unsafe-declaration-merging": "error",
    "@typescript-eslint/no-unsafe-unary-minus": "error",
    "@typescript-eslint/no-useless-default-assignment": "error",
    "@typescript-eslint/no-wrapper-object-types": "error",
    "@typescript-eslint/prefer-as-const": "error",
    "@typescript-eslint/prefer-namespace-keyword": "error",
    "@typescript-eslint/restrict-template-expressions": "error",
    "@typescript-eslint/triple-slash-reference": "error",
    "@typescript-eslint/ban-ts-comment": [
        "error",
        {
            "ts-expect-error": true,
            "ts-ignore": true,
            "ts-nocheck": true
        }
    ]
};

const safeTypingRules = {
    "@typescript-eslint/no-explicit-any": "error",
    "@typescript-eslint/no-unsafe-assignment": "error",
    "@typescript-eslint/no-unsafe-member-access": "error",
    "@typescript-eslint/no-unsafe-argument": "error",
    "@typescript-eslint/no-unsafe-return": "error",
    "@typescript-eslint/no-unsafe-call": "error",
    "@typescript-eslint/no-unsafe-type-assertion": "error",
    "@typescript-eslint/no-unnecessary-type-assertion": "error",
    "@typescript-eslint/no-non-null-assertion": "error",
    "@typescript-eslint/require-await": "error",
    "@typescript-eslint/strict-void-return": "error",
    "@typescript-eslint/unbound-method": "error",
    "@typescript-eslint/no-shadow": "error",
    "@typescript-eslint/no-empty-function": "error"
};

const strictConditionRules = {
    "@typescript-eslint/strict-boolean-expressions": [
        "error",
        {
            allowString: false,
            allowNumber: false,
            allowNullableObject: true,
            allowNullableBoolean: false
        }
    ],
    "@typescript-eslint/no-unnecessary-condition": "error"
};

const testHygieneRules = {
    "jest/no-focused-tests": "error",
    "jest/no-disabled-tests": "error",
    "jest/no-identical-title": "error",
    "jest/consistent-test-it": ["error", { fn: "it" }],
    "jest/no-conditional-in-test": "error",
    "jest/prefer-strict-equal": "error",
    "jest/valid-title": "error"
};

const timers = [
    "setTimeout",
    "setInterval",
    "setImmediate",
    "queueMicrotask"
].map((name) => ({
    name,
    message: "Usa el reloj de la sesión para programar esperas."
}));

const timeSources = [
    "Date",
    "Intl",
    "AbortSignal",
    "performance",
    "process",
    "global",
    "globalThis"
].map((name) => ({
    name,
    message: "El SDK no lee la hora actual ni usa el entorno."
}));

const nodeGlobals = [
    { name: "Buffer", message: "Usa Uint8Array: esta capa no usa Node." }
];

const sourceGlobals = [...timers, ...timeSources];
const pureGlobals = [...sourceGlobals, ...nodeGlobals];

const restrictGlobals = (globals, exceptions = []) => ({
    "no-restricted-globals": [
        "error",
        ...globals.filter(({ name }) => !exceptions.includes(name))
    ]
});

export default defineConfig(
    {
        name: "tbk/ignores",
        ignores: ["dist/**", "coverage/**", "node_modules/**"]
    },
    {
        name: "tbk/linter-options",
        linterOptions: {
            noInlineConfig: true,
            reportUnusedDisableDirectives: "error"
        }
    },
    js.configs.recommended,
    {
        name: "tbk/javascript",
        files: ["**/*.cjs"],
        languageOptions: {
            sourceType: "commonjs",
            globals: globals.node
        }
    },
    {
        name: "tbk/modules",
        files: ["**/*.js", "**/*.mjs"],
        languageOptions: {
            sourceType: "module",
            globals: globals.node
        }
    },
    {
        name: "tbk/correctness",
        rules: correctnessRules
    },
    {
        name: "tbk/typescript",
        files: ["**/*.ts", "tests/**/*.cts"],
        extends: [tseslint.configs.recommended],
        languageOptions: {
            parserOptions: {
                projectService: true,
                tsconfigRootDir: import.meta.dirname
            }
        },
        rules: typedCorrectnessRules
    },
    {
        name: "tbk/source",
        files: ["src/**/*.ts", "examples/**/*.ts"],
        rules: { ...safeTypingRules, ...strictConditionRules }
    },
    {
        name: "tbk/architecture",
        files: ["src/**/*.ts"],
        rules: {
            ...restrictGlobals(sourceGlobals),
            "local/layer-imports": ["error", { root: sourceRoot, layers }]
        }
    },
    {
        name: "tbk/timers",
        files: ["src/link/clock.ts", "src/pos.ts"],
        rules: restrictGlobals(sourceGlobals, ["setTimeout"])
    },
    {
        name: "tbk/pure-layers",
        files: [
            "src/command/**/*.ts",
            "src/errors.ts",
            "src/link/protocol/**/*.ts",
            "src/request/**/*.ts",
            "src/response/**/*.ts"
        ],
        rules: {
            ...restrictGlobals(pureGlobals),
            "@typescript-eslint/no-restricted-types": [
                "error",
                { types: { Buffer: "Usa Uint8Array: esta capa no usa Node." } }
            ]
        }
    },
    {
        name: "tbk/dates",
        files: ["src/response/posDate.ts"],
        rules: {
            ...restrictGlobals(pureGlobals, ["Date"]),
            "no-restricted-syntax": [
                "error",
                {
                    selector:
                        ":not(NewExpression[arguments.length>0]) > Identifier[name='Date']",
                    message: "Usa Date solo para validar una fecha recibida."
                }
            ]
        }
    },
    {
        name: "tbk/tests",
        files: ["tests/**/*.ts", "tests/**/*.cts"],
        plugins: { jest: jestPlugin },
        rules: {
            ...safeTypingRules,
            ...testHygieneRules
        }
    },
    {
        name: "tbk/commonjs-types",
        files: ["tests/**/*.cts"],
        rules: {
            "@typescript-eslint/no-require-imports": [
                "error",
                { allowAsImport: true }
            ]
        }
    },
    {
        name: "tbk/console-output",
        files: [
            "examples/**",
            "tests/bundle/consumers/**",
            "tests/hardware/**"
        ],
        rules: { "no-console": "off" }
    },
    prettierRecommended,
    {
        name: "tbk/local-rules",
        plugins: {
            local: {
                rules: {
                    "layer-imports": layerImports,
                    "no-comments": noComments,
                    "separated-block-statements": separatedBlockStatements
                }
            }
        },
        rules: {
            "local/no-comments": "error",
            "local/separated-block-statements": "error"
        }
    }
);

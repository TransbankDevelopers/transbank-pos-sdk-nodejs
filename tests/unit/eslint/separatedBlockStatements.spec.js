const { RuleTester } = require("eslint");
const rule = require("../../../eslint-rules/separated-block-statements.cjs");

const ruleTester = new RuleTester({
    languageOptions: { ecmaVersion: "latest", sourceType: "module" }
});

ruleTester.run("separated-block-statements", rule, {
    valid: [
        "const a = 1;\nconst b = 2;",
        "function f() {\n    const a = 1;\n\n    return a;\n}",
        "function f() {\n    return 1;\n}",
        "const a = 1;\n\nif (a) {\n    f();\n}\n\nconst b = 2;",
        "if (a) f();\nconst b = 2;",
        "const a = 1; if (a) {\n    f();\n}",
        "const a = 1;\n\n// note\nif (a) {\n    f();\n}",
        "function g() {\n    switch (a) {\n        case 1:\n            f();\n\n            return 1;\n    }\n}",
        "class A {\n    static {\n        const a = 1;\n\n        if (a) {\n            f();\n        }\n    }\n}"
    ],
    invalid: [
        {
            code: "const a = 1; // trailing\n// describes the block\nif (a) {\n    f();\n}",
            output: "const a = 1; // trailing\n\n// describes the block\nif (a) {\n    f();\n}",
            errors: [{ messageId: "missingBlankLine" }]
        },
        {
            code: "function f() {\n    const a = 1;\n    return a;\n}",
            output: "function f() {\n    const a = 1;\n\n    return a;\n}",
            errors: [{ messageId: "missingBlankLine" }]
        },
        {
            code: "const a = 1;\nif (a) {\n    f();\n}",
            output: "const a = 1;\n\nif (a) {\n    f();\n}",
            errors: [{ messageId: "missingBlankLine" }]
        },
        {
            code: "if (a) {\n    f();\n}\nconst b = 2;",
            output: "if (a) {\n    f();\n}\n\nconst b = 2;",
            errors: [{ messageId: "missingBlankLine" }]
        },
        {
            code: "const g = () => {\n    f();\n};\nconst b = 2;",
            output: "const g = () => {\n    f();\n};\n\nconst b = 2;",
            errors: [{ messageId: "missingBlankLine" }]
        },
        {
            code: "if (a) {\n    f();\n}\n\n\nif (b) {\n    g();\n}",
            output: "if (a) {\n    f();\n}\n\nif (b) {\n    g();\n}",
            errors: [{ messageId: "excessBlankLines" }]
        },
        {
            code: "function f() {\n    const a = 1;\n\n\n    return a;\n}",
            output: "function f() {\n    const a = 1;\n\n    return a;\n}",
            errors: [{ messageId: "excessBlankLines" }]
        },
        {
            code: "const a = 1;\n// note\nif (a) {\n    f();\n}",
            output: "const a = 1;\n\n// note\nif (a) {\n    f();\n}",
            errors: [{ messageId: "missingBlankLine" }]
        },
        {
            code: "const a = 1; // note\nif (a) {\n    f();\n}",
            output: "const a = 1; // note\n\nif (a) {\n    f();\n}",
            errors: [{ messageId: "missingBlankLine" }]
        },
        {
            code: "const a = 1;\n// note\n\nif (a) {\n    f();\n}",
            output: "const a = 1;\n\n// note\nif (a) {\n    f();\n}",
            errors: [{ messageId: "missingBlankLine" }]
        },
        {
            code: "function g() {\n    switch (a) {\n        case 1:\n            f();\n            return 1;\n    }\n}",
            output: "function g() {\n    switch (a) {\n        case 1:\n            f();\n\n            return 1;\n    }\n}",
            errors: [{ messageId: "missingBlankLine" }]
        }
    ]
});

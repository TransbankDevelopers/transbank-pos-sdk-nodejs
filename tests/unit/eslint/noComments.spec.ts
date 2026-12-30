import { RuleTester } from "eslint";
import rule from "../../../eslint-rules/no-comments.cjs";

const ruleTester = new RuleTester();

ruleTester.run("no-comments", rule, {
    valid: [
        "const a = 1;",
        'const url = "https://example.com";',
        "const text = `/* a */`;",
        "#!/usr/bin/env node\nrun();"
    ],
    invalid: [
        {
            code: "// note\nconst a = 1;",
            errors: [{ messageId: "comment", line: 1 }]
        },
        {
            code: "const a = 1; // note",
            errors: [{ messageId: "comment", line: 1 }]
        },
        {
            code: "/** note */\nconst a = 1;\n/* note */",
            errors: [
                { messageId: "comment", line: 1 },
                { messageId: "comment", line: 3 }
            ]
        }
    ]
});

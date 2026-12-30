import path from "node:path";
import { ESLint } from "eslint";

const root = path.join(import.meta.dirname, "../..");
const snippets = JSON.parse(process.argv[2]);
const eslint = new ESLint({ cwd: root });
const results = [];

for (const [file, code] of snippets) {
    const [result] = await eslint.lintText(`${code}\n`, {
        filePath: path.join(root, file)
    });

    results.push(
        result.messages.map(({ ruleId }) => ruleId ?? "fatal").join(" ")
    );
}

process.stdout.write(results.join("\n"));

const controlStatements = new Set([
    "IfStatement",
    "ForStatement",
    "ForInStatement",
    "ForOfStatement",
    "WhileStatement",
    "DoWhileStatement",
    "SwitchStatement",
    "TryStatement"
]);

function isMultilineControl(statement) {
    return (
        controlStatements.has(statement.type) &&
        statement.loc.start.line < statement.loc.end.line
    );
}

function getDeclaration(statement) {
    if (
        statement.type === "ExportNamedDeclaration" ||
        statement.type === "ExportDefaultDeclaration"
    ) {
        return statement.declaration;
    }

    return statement;
}

const multilineDeclarationTypes = new Set([
    "ClassDeclaration",
    "TSInterfaceDeclaration",
    "TSEnumDeclaration",
    "TSTypeAliasDeclaration",
    "TSModuleDeclaration"
]);

function containsMultilineFunction(node) {
    if (!node || typeof node !== "object") return false;

    if (
        ["ArrowFunctionExpression", "FunctionExpression"].includes(node.type) &&
        node.loc.start.line < node.loc.end.line
    ) {
        return true;
    }

    for (const [key, value] of Object.entries(node)) {
        if (["parent", "loc", "range", "tokens", "comments"].includes(key))
            continue;

        if (Array.isArray(value)) {
            if (
                value.some(
                    (child) =>
                        child &&
                        typeof child.type === "string" &&
                        containsMultilineFunction(child)
                )
            ) {
                return true;
            }
        } else if (
            value &&
            typeof value.type === "string" &&
            containsMultilineFunction(value)
        ) {
            return true;
        }
    }

    return false;
}

function isMultilineFunctionStatement(statement) {
    const declaration = getDeclaration(statement);

    if (!declaration) return false;

    if (declaration.type === "FunctionDeclaration") {
        return (
            Boolean(declaration.body) &&
            declaration.loc.start.line < declaration.loc.end.line
        );
    }

    if (multilineDeclarationTypes.has(declaration.type)) {
        return declaration.loc.start.line < declaration.loc.end.line;
    }

    return containsMultilineFunction(declaration);
}

function isMultilineBlock(statement) {
    return (
        isMultilineControl(statement) || isMultilineFunctionStatement(statement)
    );
}

const functionTypes = new Set(["FunctionDeclaration", "TSDeclareFunction"]);

function isOverloadImplementationPair(previous, current) {
    const previousDeclaration = getDeclaration(previous);
    const currentDeclaration = getDeclaration(current);

    return (
        functionTypes.has(previousDeclaration?.type) &&
        functionTypes.has(currentDeclaration?.type) &&
        !previousDeclaration.body &&
        currentDeclaration.body &&
        previousDeclaration.id?.name === currentDeclaration.id?.name
    );
}

function requiresSeparation(previous, current) {
    if (current.loc.start.line === previous.loc.end.line) return false;

    if (isOverloadImplementationPair(previous, current)) return false;

    return (
        isMultilineBlock(previous) ||
        isMultilineBlock(current) ||
        current.type === "ReturnStatement"
    );
}

const rule = {
    meta: {
        type: "layout",
        docs: {
            description:
                "Require blank lines around multiline blocks and before returns"
        },
        fixable: "whitespace",
        schema: [],
        messages: {
            missingBlankLine:
                "Agrega una línea en blanco antes de este statement.",
            excessBlankLines:
                "Deja una sola línea en blanco entre estos bloques."
        }
    },
    create(context) {
        const sourceCode = context.sourceCode;
        const comments = sourceCode.getAllComments();

        function findLeadingComments(previous, current) {
            let lowerBound = 0;
            let upperBound = comments.length;

            while (lowerBound < upperBound) {
                const middle = Math.floor((lowerBound + upperBound) / 2);

                if (comments[middle].range[0] < previous.range[1]) {
                    lowerBound = middle + 1;
                } else {
                    upperBound = middle;
                }
            }

            const leadingComments = [];

            for (let index = lowerBound; index < comments.length; index += 1) {
                const comment = comments[index];

                if (comment.range[0] > current.range[0]) break;

                if (
                    comment.range[1] <= current.range[0] &&
                    comment.loc.start.line >= previous.loc.end.line
                ) {
                    leadingComments.push(comment);
                }
            }

            return leadingComments;
        }

        function countBlankLines(fromLine, toLine) {
            return sourceCode.lines
                .slice(fromLine, toLine - 1)
                .filter((line) => line.trim() === "").length;
        }

        function getIndentation(line) {
            return sourceCode.lines[line - 1].match(/^\s*/)?.[0] ?? "";
        }

        function buildCommentFixes(fixer, previous, current, leadingComments) {
            const leadingComment = leadingComments[0];
            const lastLeadingComment = leadingComments.at(-1);
            const currentLine = current.loc.start.line;
            const commentLine = leadingComment.loc.start.line;
            const commentIsInline = commentLine === previous.loc.end.line;
            const blankLinesBeforeComment = countBlankLines(
                previous.loc.end.line,
                commentLine
            );
            const blankLinesAfterComment = countBlankLines(
                lastLeadingComment.loc.end.line,
                currentLine
            );
            const fixes = [];

            if (commentIsInline) {
                fixes.push(
                    fixer.replaceTextRange(
                        [lastLeadingComment.range[1], current.range[0]],
                        `\n\n${getIndentation(currentLine)}`
                    )
                );
            } else if (blankLinesBeforeComment !== 1) {
                fixes.push(
                    fixer.replaceTextRange(
                        [previous.range[1], leadingComment.range[0]],
                        `\n\n${getIndentation(commentLine)}`
                    )
                );
            }

            if (
                !commentIsInline &&
                blankLinesBeforeComment === 0 &&
                blankLinesAfterComment > 0
            ) {
                fixes.push(
                    fixer.replaceTextRange(
                        [lastLeadingComment.range[1], current.range[0]],
                        `\n${getIndentation(currentLine)}`
                    )
                );
            }

            return fixes;
        }

        function checkCommentedSeparation(previous, current, leadingComments) {
            const lastLeadingComment = leadingComments.at(-1);
            const commentLine = leadingComments[0].loc.start.line;
            const commentIsInline = commentLine === previous.loc.end.line;
            const blankLinesBeforeComment = countBlankLines(
                previous.loc.end.line,
                commentLine
            );
            const blankLinesAfterComment = countBlankLines(
                lastLeadingComment.loc.end.line,
                current.loc.start.line
            );
            const inlineSpacingNeedsFix =
                commentIsInline && blankLinesAfterComment !== 1;
            const leadingSpacingNeedsFix =
                !commentIsInline && blankLinesBeforeComment !== 1;

            if (!inlineSpacingNeedsFix && !leadingSpacingNeedsFix) return;

            context.report({
                node: current,
                messageId: "missingBlankLine",
                fix: (fixer) =>
                    buildCommentFixes(fixer, previous, current, leadingComments)
            });
        }

        function buildExcessBlankLinesFix(fixer, previous, current) {
            const blankLineNumbers = [];

            for (
                let line = previous.loc.end.line + 1;
                line < current.loc.start.line;
                line += 1
            ) {
                if (sourceCode.lines[line - 1].trim() === "")
                    blankLineNumbers.push(line);
            }

            return blankLineNumbers.slice(1).map((line) => {
                const start = sourceCode.getIndexFromLoc({ line, column: 0 });
                const end = sourceCode.getIndexFromLoc({
                    line: line + 1,
                    column: 0
                });

                return fixer.removeRange([start, end]);
            });
        }

        function buildMissingBlankLineFix(fixer, current) {
            const lineStart = sourceCode.getIndexFromLoc({
                line: current.loc.start.line,
                column: 0
            });

            return fixer.insertTextBeforeRange([lineStart, lineStart], "\n");
        }

        function checkBlankLines(previous, current) {
            const blankLineCount = countBlankLines(
                previous.loc.end.line,
                current.loc.start.line
            );
            const consecutiveMultilineBlocks =
                isMultilineBlock(previous) && isMultilineBlock(current);
            const exactSpacingRequired =
                consecutiveMultilineBlocks ||
                current.type === "ReturnStatement";

            if (
                blankLineCount === 1 ||
                (blankLineCount > 1 && !exactSpacingRequired)
            )
                return;

            const excess = blankLineCount > 1;

            context.report({
                node: current,
                messageId: excess ? "excessBlankLines" : "missingBlankLine",
                fix: (fixer) =>
                    excess
                        ? buildExcessBlankLinesFix(fixer, previous, current)
                        : buildMissingBlankLineFix(fixer, current)
            });
        }

        function checkStatements(statements) {
            for (let index = 1; index < statements.length; index += 1) {
                const previous = statements[index - 1];
                const current = statements[index];

                if (!requiresSeparation(previous, current)) continue;

                const leadingComments = findLeadingComments(previous, current);

                if (leadingComments.length > 0) {
                    checkCommentedSeparation(
                        previous,
                        current,
                        leadingComments
                    );
                } else {
                    checkBlankLines(previous, current);
                }
            }
        }

        return {
            Program(node) {
                checkStatements(node.body);
            },
            BlockStatement(node) {
                checkStatements(node.body);
            },
            SwitchCase(node) {
                checkStatements(node.consequent);
            },
            StaticBlock(node) {
                checkStatements(node.body);
            },
            TSModuleBlock(node) {
                checkStatements(node.body);
            }
        };
    }
};

module.exports = rule;

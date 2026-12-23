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

const skippedKeys = new Set(["parent", "loc", "range", "tokens", "comments"]);

function isNode(value) {
    return Boolean(value) && typeof value.type === "string";
}

function isMultilineFunctionNode(node) {
    return (
        ["ArrowFunctionExpression", "FunctionExpression"].includes(node.type) &&
        node.loc.start.line < node.loc.end.line
    );
}

function childNodes(node) {
    return Object.entries(node)
        .filter(([key]) => !skippedKeys.has(key))
        .flatMap(([, value]) => (Array.isArray(value) ? value : [value]))
        .filter(isNode);
}

function containsMultilineFunction(node) {
    if (!node || typeof node !== "object") return false;

    if (isMultilineFunctionNode(node)) return true;

    return childNodes(node).some(containsMultilineFunction);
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

function findLeadingComments(comments, previous, current) {
    const firstIndex = comments.findIndex(
        (comment) => comment.range[0] >= previous.range[1]
    );
    const leadingComments = [];

    if (firstIndex === -1) return leadingComments;

    for (let index = firstIndex; index < comments.length; index += 1) {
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

function countBlankLines(sourceCode, fromLine, toLine) {
    return sourceCode.lines
        .slice(fromLine, toLine - 1)
        .filter((line) => line.trim() === "").length;
}

function getIndentation(sourceCode, line) {
    return sourceCode.lines[line - 1].match(/^\s*/)?.[0] ?? "";
}

function describeCommentSpacing(
    sourceCode,
    previous,
    current,
    leadingComments
) {
    const leadingComment = leadingComments[0];
    const lastLeadingComment = leadingComments.at(-1);
    const commentLine = leadingComment.loc.start.line;

    return {
        leadingComment,
        lastLeadingComment,
        commentLine,
        commentIsInline: commentLine === previous.loc.end.line,
        blankLinesBeforeComment: countBlankLines(
            sourceCode,
            previous.loc.end.line,
            commentLine
        ),
        blankLinesAfterComment: countBlankLines(
            sourceCode,
            lastLeadingComment.loc.end.line,
            current.loc.start.line
        )
    };
}

function buildCommentFixes(sourceCode, fixer, previous, current, spacing) {
    const currentLine = current.loc.start.line;
    const fixes = [];

    if (spacing.commentIsInline) {
        fixes.push(
            fixer.replaceTextRange(
                [spacing.lastLeadingComment.range[1], current.range[0]],
                `\n\n${getIndentation(sourceCode, currentLine)}`
            )
        );
    } else if (spacing.blankLinesBeforeComment !== 1) {
        fixes.push(
            fixer.replaceTextRange(
                [previous.range[1], spacing.leadingComment.range[0]],
                `\n\n${getIndentation(sourceCode, spacing.commentLine)}`
            )
        );
    }

    if (
        !spacing.commentIsInline &&
        spacing.blankLinesBeforeComment === 0 &&
        spacing.blankLinesAfterComment > 0
    ) {
        fixes.push(
            fixer.replaceTextRange(
                [spacing.lastLeadingComment.range[1], current.range[0]],
                `\n${getIndentation(sourceCode, currentLine)}`
            )
        );
    }

    return fixes;
}

function checkCommentedSeparation(context, previous, current, leadingComments) {
    const sourceCode = context.sourceCode;
    const spacing = describeCommentSpacing(
        sourceCode,
        previous,
        current,
        leadingComments
    );
    const inlineSpacingNeedsFix =
        spacing.commentIsInline && spacing.blankLinesAfterComment !== 1;
    const leadingSpacingNeedsFix =
        !spacing.commentIsInline && spacing.blankLinesBeforeComment !== 1;

    if (!inlineSpacingNeedsFix && !leadingSpacingNeedsFix) return;

    context.report({
        node: current,
        messageId: "missingBlankLine",
        fix: (fixer) =>
            buildCommentFixes(sourceCode, fixer, previous, current, spacing)
    });
}

function buildExcessBlankLinesFix(sourceCode, fixer, previous, current) {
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
        const end = sourceCode.getIndexFromLoc({ line: line + 1, column: 0 });

        return fixer.removeRange([start, end]);
    });
}

function buildMissingBlankLineFix(sourceCode, fixer, current) {
    const lineStart = sourceCode.getIndexFromLoc({
        line: current.loc.start.line,
        column: 0
    });

    return fixer.insertTextBeforeRange([lineStart, lineStart], "\n");
}

function checkBlankLines(context, previous, current) {
    const sourceCode = context.sourceCode;
    const blankLineCount = countBlankLines(
        sourceCode,
        previous.loc.end.line,
        current.loc.start.line
    );
    const consecutiveMultilineBlocks =
        isMultilineBlock(previous) && isMultilineBlock(current);
    const exactSpacingRequired =
        consecutiveMultilineBlocks || current.type === "ReturnStatement";

    if (blankLineCount === 1 || (blankLineCount > 1 && !exactSpacingRequired))
        return;

    const excess = blankLineCount > 1;

    context.report({
        node: current,
        messageId: excess ? "excessBlankLines" : "missingBlankLine",
        fix: (fixer) =>
            excess
                ? buildExcessBlankLinesFix(sourceCode, fixer, previous, current)
                : buildMissingBlankLineFix(sourceCode, fixer, current)
    });
}

function checkStatements(context, comments, statements) {
    for (let index = 1; index < statements.length; index += 1) {
        const previous = statements[index - 1];
        const current = statements[index];

        if (!requiresSeparation(previous, current)) continue;

        const leadingComments = findLeadingComments(
            comments,
            previous,
            current
        );
        const ownLineComments = leadingComments.filter(
            (comment) => comment.loc.start.line > previous.loc.end.line
        );
        const trailingComments = leadingComments.filter(
            (comment) => comment.loc.start.line === previous.loc.end.line
        );

        if (ownLineComments.length > 0 && trailingComments.length > 0) {
            checkCommentedSeparation(
                context,
                trailingComments.at(-1),
                current,
                ownLineComments
            );
        } else if (leadingComments.length > 0) {
            checkCommentedSeparation(
                context,
                previous,
                current,
                leadingComments
            );
        } else {
            checkBlankLines(context, previous, current);
        }
    }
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
        const comments = context.sourceCode.getAllComments();

        const check = (statements) =>
            checkStatements(context, comments, statements);

        return {
            Program: (node) => check(node.body),
            BlockStatement: (node) => check(node.body),
            SwitchCase: (node) => check(node.consequent),
            StaticBlock: (node) => check(node.body),
            TSModuleBlock: (node) => check(node.body)
        };
    }
};

module.exports = rule;

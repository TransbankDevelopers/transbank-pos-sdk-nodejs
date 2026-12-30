module.exports = {
    meta: {
        type: "suggestion",
        docs: { description: "Disallow comments" },
        schema: [],
        messages: {
            comment:
                "No agregues comentarios: explica la intención con nombres."
        }
    },
    create(context) {
        const report = (comment) => {
            context.report({ loc: comment.loc, messageId: "comment" });
        };

        return {
            Program: () => {
                context.sourceCode
                    .getAllComments()
                    .filter(({ type }) => type !== "Shebang")
                    .forEach(report);
            }
        };
    }
};

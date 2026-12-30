const path = require("node:path");

const EXTENSION = /\.[cm]?[jt]s$/;

const stringSchema = { type: "array", items: { type: "string" } };

const schema = [
    {
        type: "object",
        required: ["root", "layers"],
        additionalProperties: false,
        properties: {
            root: { type: "string" },
            layers: {
                type: "object",
                additionalProperties: {
                    type: "object",
                    required: ["modules", "uses"],
                    additionalProperties: false,
                    properties: {
                        modules: stringSchema,
                        uses: stringSchema,
                        packages: stringSchema
                    }
                }
            }
        }
    }
];

const messages = {
    forbiddenLayer: "La capa {{from}} no puede importar de la capa {{to}}.",
    forbiddenPackage: "La capa {{from}} no puede importar el paquete {{to}}.",
    unknownFile:
        "Este archivo no pertenece a ninguna capa: agrégalo en eslint-rules/layers.cjs.",
    unknownModule: "Este import no lleva a una capa conocida."
};

function isInside(moduleName, layerModule) {
    return (
        moduleName === layerModule || moduleName.startsWith(`${layerModule}/`)
    );
}

function findLayer(layers, moduleName) {
    const matches = Object.entries(layers)
        .flatMap(([name, layer]) =>
            layer.modules.map((layerModule) => ({ name, layerModule }))
        )
        .filter(({ layerModule }) => isInside(moduleName, layerModule))
        .sort((a, b) => b.layerModule.length - a.layerModule.length);

    return matches[0]?.name;
}

function moduleNameOf(root, file) {
    const relative = path.relative(root, file).split(path.sep).join("/");

    return relative.replace(EXTENSION, "") || "index";
}

function isRequire(node) {
    return node.callee.type === "Identifier" && node.callee.name === "require";
}

function findProblem({ layers, root, file, from }, source) {
    if (typeof source !== "string") return { messageId: "unknownModule" };

    if (!source.startsWith(".")) {
        return layers[from].packages?.includes(source)
            ? null
            : { messageId: "forbiddenPackage", data: { from, to: source } };
    }

    const target = path.resolve(path.dirname(file), source);
    const to = findLayer(layers, moduleNameOf(root, target));

    if (to === undefined) return { messageId: "unknownModule" };

    return to === from || layers[from].uses.includes(to)
        ? null
        : { messageId: "forbiddenLayer", data: { from, to } };
}

module.exports = {
    meta: {
        type: "problem",
        docs: { description: "Restrict the imports between layers" },
        schema,
        messages
    },
    create(context) {
        const [{ root: rootName, layers }] = context.options;
        const root = path.resolve(context.cwd, rootName);
        const file = context.filename;
        const moduleName = moduleNameOf(root, file);

        if (moduleName.startsWith("../")) return {};

        const from = findLayer(layers, moduleName);

        if (from === undefined) {
            return {
                Program: (node) =>
                    context.report({ node, messageId: "unknownFile" })
            };
        }

        const check = (node, source) => {
            const problem = findProblem(
                { layers, root, file, from },
                source?.value
            );

            if (problem !== null) context.report({ node, ...problem });
        };

        const checkSource = (node) => check(node, node.source);

        return {
            ImportDeclaration: checkSource,
            ExportAllDeclaration: checkSource,
            "ExportNamedDeclaration[source]": checkSource,
            ImportExpression: checkSource,
            TSImportType: checkSource,
            TSExternalModuleReference: (node) => check(node, node.expression),
            CallExpression: (node) => {
                if (isRequire(node)) check(node, node.arguments[0]);
            }
        };
    }
};

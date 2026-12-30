export default {
    testEnvironment: "node",
    extensionsToTreatAsEsm: [".ts"],
    transform: {
        "^.+\\.ts$": [
            "ts-jest",
            { tsconfig: "tests/tsconfig.json", useESM: true }
        ]
    },
    moduleNameMapper: { "^(\\.{1,2}/.*)\\.js$": "$1" }
};

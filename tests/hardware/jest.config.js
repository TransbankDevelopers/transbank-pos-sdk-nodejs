module.exports = {
    rootDir: "../..",
    testEnvironment: "node",
    transform: {
        "^.+\\.ts$": ["ts-jest", { tsconfig: "tests/tsconfig.json" }]
    },
    testMatch: ["<rootDir>/tests/hardware/**/*.hardware.ts"],
    testTimeout: 200000
};

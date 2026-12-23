module.exports = {
    rootDir: "../..",
    testEnvironment: "node",
    transform: {
        "^.+\\.ts$": ["ts-jest", { tsconfig: "tsconfig.json" }]
    },
    testMatch: ["<rootDir>/tests/hardware/**/*.hardware.js"],
    testTimeout: 200000
};

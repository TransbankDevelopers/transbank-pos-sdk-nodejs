module.exports = {
    rootDir: "../..",
    testEnvironment: "node",
    setupFilesAfterEnv: ["<rootDir>/tests/e2e/jest.setup.js"],
    testMatch: [
        "<rootDir>/tests/characterization/**/*.spec.js",
        "<rootDir>/tests/e2e/**/*.spec.js"
    ],
    moduleNameMapper: {
        "^(\\.\\./)+index$": "<rootDir>/dist/transbank.js"
    },
    testTimeout: 15000
};

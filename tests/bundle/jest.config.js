module.exports = {
    rootDir: "../..",
    testEnvironment: "node",
    setupFilesAfterEnv: ["<rootDir>/tests/e2e/jest.setup.js"],
    testMatch: [
        "<rootDir>/tests/characterization/**/*.spec.js",
        "<rootDir>/tests/e2e/**/*.spec.js",
        "<rootDir>/tests/unit/package.spec.js"
    ],
    moduleNameMapper: {
        "^(\\.\\./)+src/index$": "<rootDir>/dist/index.js"
    },
    testTimeout: 15000
};

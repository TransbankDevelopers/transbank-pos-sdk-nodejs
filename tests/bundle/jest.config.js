module.exports = {
    rootDir: "../..",
    testEnvironment: "node",
    setupFilesAfterEnv: ["<rootDir>/tests/support/jest.setup.ts"],
    transform: {
        "^.+\\.ts$": ["ts-jest", { tsconfig: "tests/tsconfig.json" }]
    },
    testMatch: [
        "<rootDir>/tests/characterization/**/*.spec.ts",
        "<rootDir>/tests/e2e/**/*.spec.ts",
        "<rootDir>/tests/autoservicio/**/*.spec.ts",
        "<rootDir>/tests/integrado/**/*.spec.ts",
        "<rootDir>/tests/unit/package.spec.ts"
    ],
    moduleNameMapper: {
        "^(\\.\\./)+src/index$": "<rootDir>/dist/index.js"
    },
    testTimeout: 15000
};

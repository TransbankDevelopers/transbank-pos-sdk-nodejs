import base from "./jest.base.config.js";

export default {
    ...base,
    setupFilesAfterEnv: ["<rootDir>/tests/support/jest.setup.ts"],
    testMatch: ["**/tests/**/*.spec.ts"],
    testTimeout: 15000,
    collectCoverageFrom: ["src/**/*.ts"],
    coverageReporters: ["lcov", "text-summary"]
};

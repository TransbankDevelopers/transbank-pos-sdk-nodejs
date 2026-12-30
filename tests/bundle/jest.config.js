import base from "../../jest.base.config.js";

export default {
    ...base,
    rootDir: "../..",
    setupFilesAfterEnv: ["<rootDir>/tests/support/jest.setup.ts"],
    testMatch: [
        "<rootDir>/tests/autoservicio/**/*.spec.ts",
        "<rootDir>/tests/bundle/**/*.bundle.ts",
        "<rootDir>/tests/integrado/**/*.spec.ts",
        "<rootDir>/tests/unit/package.spec.ts"
    ],
    moduleNameMapper: {
        "^(\\.\\./)+src/index\\.js$": "<rootDir>/dist/index.js",
        ...base.moduleNameMapper
    },
    testTimeout: 15000
};

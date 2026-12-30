import base from "../../jest.base.config.js";

export default {
    ...base,
    rootDir: "../..",
    testMatch: ["<rootDir>/tests/hardware/**/*.hardware.ts"],
    testTimeout: 200000
};

import { describe, expect, it } from "@jest/globals";
import { systemClock } from "../../../src/link/clock.js";

const wait = (ms: number): Promise<void> =>
    new Promise((resolve) => {
        systemClock.schedule(resolve, ms);
    });

describe("system clock", () => {
    it("runs the callback once after the delay", async () => {
        let runs = 0;

        systemClock.schedule(() => {
            runs += 1;
        }, 1);

        await wait(20);

        expect(runs).toBe(1);
    });

    it("does not run a cancelled callback", async () => {
        let runs = 0;

        const cancel = systemClock.schedule(() => {
            runs += 1;
        }, 1);

        cancel();
        await wait(20);

        expect(runs).toBe(0);
    });
});

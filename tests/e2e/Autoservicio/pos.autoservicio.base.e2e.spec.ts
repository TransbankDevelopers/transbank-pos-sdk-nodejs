import { describe } from "@jest/globals";
import { setupSuiteContext } from "../helpers/suiteContext";
import { describePosBaseTests } from "../shared/posBase.shared";

describe("POS Autoservicio - POSBase", () => {
    const suite = setupSuiteContext();

    describePosBaseTests({
        createPos: () => suite.createAutoservicio()
    });
});

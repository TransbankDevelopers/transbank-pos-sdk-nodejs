const { PosIntegrado, NotConnectedError } = require("transbank-pos-sdk");

new PosIntegrado().poll().catch((error) => {
    console.log(error instanceof NotConnectedError);
});

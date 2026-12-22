const STX = 0x02;
const ETX = 0x03;

const buildCommandFrame = (payload) => {
    const body = Buffer.from(`${payload}`, "latin1");
    const lrc = body.reduce((accumulator, byte) => accumulator ^ byte, ETX);

    return Buffer.concat([Buffer.from([STX]), body, Buffer.from([ETX, lrc])]);
};

module.exports = {
    buildCommandFrame
};

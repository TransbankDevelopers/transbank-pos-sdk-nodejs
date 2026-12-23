const STX = 0x02;
const ETX = 0x03;

export const buildCommandFrame = (payload: string): Buffer => {
    const body = Buffer.from(`${payload}`, "latin1");
    const lrc = body.reduce((accumulator, byte) => accumulator ^ byte, ETX);

    return Buffer.concat([Buffer.from([STX]), body, Buffer.from([ETX, lrc])]);
};

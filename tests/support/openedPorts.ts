import { SerialPortMock } from "serialport";

export type MockBinding = NonNullable<SerialPortMock["port"]>;

let lastOpened: MockBinding | undefined;

const { binding } = SerialPortMock;
const open = binding.open.bind(binding);

binding.open = async (options) => {
    lastOpened = await open(options);

    return lastOpened;
};

export const forgetOpenedPort = (): void => {
    lastOpened = undefined;
};

export const lastOpenedPort = (): MockBinding | undefined => lastOpened;

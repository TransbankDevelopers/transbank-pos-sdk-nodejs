module.exports = {
    entry: {
        modules: ["index"],
        uses: [
            "autoservicio",
            "command",
            "errors",
            "integrado",
            "pos",
            "request",
            "response"
        ]
    },
    autoservicio: {
        modules: ["autoservicio"],
        uses: ["command", "connection", "pos", "request", "response"]
    },
    integrado: {
        modules: ["integrado"],
        uses: ["command", "connection", "pos", "request", "response"]
    },
    pos: {
        modules: ["pos"],
        uses: ["command", "connection", "response"],
        packages: ["node:events"]
    },
    connection: {
        modules: ["connection"],
        uses: [
            "client",
            "command",
            "errors",
            "exchange",
            "link",
            "publicError",
            "safeLogger",
            "serialLink"
        ]
    },
    publicError: { modules: ["publicError"], uses: ["errors", "exchange"] },
    safeLogger: { modules: ["safeLogger"], uses: ["link"] },
    client: { modules: ["client"], uses: ["exchange", "link"] },
    exchange: { modules: ["exchange"], uses: ["deadline", "link"] },
    deadline: { modules: ["deadline"], uses: ["link"] },
    command: { modules: ["command"], uses: ["response"] },
    request: { modules: ["request"], uses: ["errors"] },
    response: { modules: ["response"], uses: ["errors"] },
    errors: { modules: ["errors"], uses: [] },
    serialLink: {
        modules: ["link/serial"],
        uses: ["link", "serialTransport"]
    },
    link: { modules: ["link"], uses: ["protocol", "transport"] },
    protocol: { modules: ["link/protocol"], uses: [] },
    serialTransport: {
        modules: ["link/transport/serial"],
        uses: ["transport"],
        packages: ["serialport"]
    },
    transport: { modules: ["link/transport"], uses: [] }
};

const { buildCommandFrame } = require("./helpers/lrc");
const { SerialPort } = require("serialport")
const EventEmitter = require('events');
const { InterByteTimeoutParser } = require("@serialport/parser-inter-byte-timeout")
const responseMessages = require("./responseCodes");
const { normalizeEmptyField, parseNumber } = require("./helpers/fieldParser");
const ACK = 0x06
const FUNCTION_CODE_INTERMEDIATE_MESSAGE = "0900";
const FUNCTION_CODE_SALES_DETAIL_RESPONSE = "0261";
const SUCCESSFUL_RESPONSE_CODE = 0;

module.exports = class POSBase extends EventEmitter {

    constructor() {
        super()

        this.currentPort = null
        this.connected = false
        this.defaultBaudRate = this.constructor.name === 'POSAutoservicio' ? 19200 : 115200 
        this.ackTimeout = 2000
        this.posTimeout = 150000
        this.debugEnabled = false
        this.port = null
        this.responseAsString = true
        this.waiting = false
        this.connecting = false;

        this.responseCallback = function () {
        }
        this.ackCallback = function () {
        }
    }

    /*
     |--------------------------------------------------------------------------
     | Getters and Setters
     |--------------------------------------------------------------------------
     */

    debug(...args) {
        if (this.debugEnabled) {
            console.log(...args)
        }
    }

    setDebug(debug = true) {
        this.debugEnabled = debug
    }

    getResponsesAsString() {
        this.responseAsString = true
    }

    getResponsesAsHexArray() {
        this.responseAsString = false
    }

    getConnectedPort() {
        return this.currentPort
    }

    isConnected() {
        return this.connected
    }


    raw_serial_port() {
        return this.port
    }

    raw_parser() {
        return this.parser
    }

    listPorts() {
        return SerialPort.list()
    }

    bufferToPrintableString(buffer) {
        let printableString = "";
        const lrcIndex = buffer.length - 1;
        
        buffer.forEach((char, index) => {
            if(index === lrcIndex) {
                printableString += `{0x${char.toString(16).padStart(2, "0")}}`;
            }
            else {
                printableString += 32 <= char && char < 126 
                  ? String.fromCharCode(char) : `{0x${char.toString(16).padStart(2, "0")}}`;
            }
        });
        return printableString;
    }

    /*
     |--------------------------------------------------------------------------
     | Serial Port Handling
     |--------------------------------------------------------------------------
     */


    connect(portName = null, baudRate = this.defaultBaudRate) {
        this.debug("Connecting to " + portName + " @" + baudRate)

        return new Promise((resolve, reject) => {
            // Block so just one connect command can be sent at a time
            if (this.connecting === true) {
                return reject(new Error("Another connect command was already sent and it is still waiting"))
            }

            if (this.connected) {
                this.debug("Trying to connect to a port while its already connected. Disconnecting... ")
                this.disconnect().then(() => {
                    resolve(this.connect(portName, baudRate))
                }).catch(() => {
                    resolve(this.connect(portName, baudRate))
                })
                this.connecting = false
                return
            }

            this.connecting = true

            this.port = new SerialPort({
                path: portName,
                baudRate: baudRate,
                autoOpen: false
            })

            this.port.open((err) => {
                if (err) {
                    this.debug("Error opening port", err)
                    return reject(new Error('Could not open serial connection...'));
                }
            })
            this.parser = this.port.pipe(new InterByteTimeoutParser({ interval: 100 }))

            this.parser.on("data", (data) => {
                this.debug(`IN <-- ${this.bufferToPrintableString(data)}`)

                // Primero, se recibe un ACK
                if (this.itsAnACK(data)) {
                    if (typeof this.ackCallback === "function") {
                        this.ackCallback(data)
                    }
                    return
                }

                // Si se recibió una respuesta (diferente a un ACK) entonces responder con un ACK y mandar el mensaje por callback
                this.port.write(Buffer.from([ACK]))
                this.debug(`OUT --> ${this.bufferToPrintableString([ACK])}`)
                if (typeof this.responseCallback === "function") {
                    this.responseCallback(data)
                }

            }) // will emit data if there is a pause between packets of at least 30ms


            this.port.on("open", () => {
                this.debug("Port opened")
                this.connected = true
                this.poll().then(() => {
                    this.currentPort = portName
                    this.emit('port_opened', this.currentPort);
                    resolve(true)
                }).catch(async (e) => {
                    this.connected = false
                    this.waiting = false
                    this.currentPort = null
                    if (this.port.isOpen) {
                        await this.disconnect();
                    }
                    reject(e)
                })

            })

            this.port.on("close", () => {
                this.debug("Port closed")
                this.currentPort = null
                this.waiting = false
                this.connected = false
                this.emit('port_closed');
            })

            this.connecting = false
        })
    }

    disconnect() {
        return new Promise((resolve, reject) => {

            if (!this.port?.isOpen) {
                resolve(true)
                return
            }

            this.port.close((error) => {
                if (error) {
                    this.debug("Error closing port", error)
                    reject(error)
                } else {
                    this.debug("Port closed successfully")
                    resolve(true);
                }
            })

        })

    }

    async autoconnect(baudrate = this.defaultBaudRate) {
        // Block so just one autoconnect command can be sent at a time
        if (this.connecting === true) {
            this.debug("It is already trying to connect. Please wait for it to finish")
            return false
        }

        const ports = await this.listPorts()

        for (let port of ports) {
            this.debug("Trying to connect to " + port.path)
            try {
                await this.connect(port.path, baudrate)
                this.connecting = false;
                return port
            } catch (e) {
                this.debug("Error to connect " + port.path)
                console.log(e)
            }
        }

        this.connecting = false;
        this.debug("Autoconnection failed")
        return false
    }

    send(payload, waitResponse = true, callback = null) {
        return new Promise((resolve, reject) => {
            if (!this.connected) {
                return reject(new Error("You have to connect to a POS to send this message: " + payload.toString()))
            }
            // Block so just one message can be sent at a time
            if (this.waiting === true) {
                return reject(new Error("Another message was already sent and it is still waiting for a response from the POS"))
            }
            this.waiting = true

            // Assert the ack arrives before the given timeout.
            let timeout = setTimeout(() => {
                this.waiting = false
                clearTimeout(responseTimeout)
                reject(new Error("ACK has not been received in " + this.ackTimeout + " ms."))
            }, this.ackTimeout)

            // Defines what should happen when the ACK is received
            this.ackCallback = () => {
                clearTimeout(timeout)
                if (!waitResponse) {
                    clearTimeout(responseTimeout)
                    this.waiting = false
                    resolve(true)
                }
            }

            // Prepare the message
            let buffer = buildCommandFrame(payload)

            this.debug(`OUT --> ${this.bufferToPrintableString(buffer)}`)

            //Send the message
            this.port.write(buffer, function (err) {
                if (err) {
                    this.debug("Error sending message", err)
                    reject(new Error('Failed to send message to POS.'));
                }
            })

            let responseTimeout = setTimeout(() => {
                this.waiting = false
                reject(new Error(`Response of POS has not been received in ${this.posTimeout / 1000} seconds`))
            }, this.posTimeout)
            
            // Wait for the response and fullfill the Promise
            this.responseCallback = (data) => {
                clearTimeout(responseTimeout)
                let response = data

                if (this.responseAsString) {
                    response = data.toString().slice(1, -2)
                }
                let functionCode = data.toString().slice(1, 5)

                if (functionCode === FUNCTION_CODE_INTERMEDIATE_MESSAGE) { 
                    if (typeof callback === "function"){
                        callback(this.intermediateResponse(response), data)
                    }
                    return
                }

                if (functionCode === FUNCTION_CODE_SALES_DETAIL_RESPONSE) {
                    responseTimeout = setTimeout(() => {
                        this.waiting = false
                        reject(new Error(`Response of POS has not been received in ${this.posTimeout / 1000} seconds after last message`))
                    }, this.posTimeout)
                    if (typeof callback === "function") {
                        const isFinished = callback(response, data);
                        if (isFinished) {
                            clearTimeout(responseTimeout);
                            this.waiting = false;
                            resolve(response, data);
                        }
                        return; 
                    }
                    clearTimeout(responseTimeout)
                }

                this.waiting = false
                resolve(response, data)
            }
        })
    }

    getResponseMessage(response) {
        return typeof responseMessages[response] !== "undefined" ? responseMessages[response] : null
    }

    itsAnACK(data) {
        return Buffer.compare(data, Buffer.from([ACK])) === 0
    }

    /*  
     |--------------------------------------------------------------------------
     | Shared Commands
     |--------------------------------------------------------------------------
    */

    poll() {
        return this.send("0100", false)
    }

    loadKeys() {
        return this.send("0800").then((data) => {
            let chunks = data.split("|")
            const responseCode = parseNumber(chunks[1]);
            return {
                functionCode: normalizeEmptyField(chunks[0]),
                responseCode: responseCode,
                commerceCode: parseNumber(chunks[2]),
                terminalId: normalizeEmptyField(chunks[3]),
                responseMessage: this.getResponseMessage(responseCode),
                success: responseCode === SUCCESSFUL_RESPONSE_CODE,
                rawResponse: normalizeEmptyField(data, false)
            }
        })
    }

    intermediateResponse(payload) {
        let chunks = payload.split("|")
        let response = {
            responseCode: parseNumber(chunks[1]),
            responseMessage: this.getResponseMessage(parseNumber(chunks[1])),
            rawResponse: normalizeEmptyField(payload, false)
        }

        return response;
    }
}
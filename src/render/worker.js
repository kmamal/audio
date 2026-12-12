const { parentPort } = require('node:worker_threads')
const { RenderHost } = require('./host')

const host = new RenderHost((messages, transfer) => { parentPort.postMessage(messages, transfer) })
parentPort.on('message', (batch) => { host.receive(batch) })

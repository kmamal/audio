const Os = require('node:os')
const Decoders = require('@kmamal/media-decoders')
const { toShared } = require('./remote/shared')
const { MAX_BUFFER_LENGTH } = require('./constants')

const toBytes = (data) => {
	if (data instanceof Uint8Array) { return data }
	if (ArrayBuffer.isView(data)) { return new Uint8Array(data.buffer, data.byteOffset, data.byteLength) }
	if (data instanceof ArrayBuffer || data instanceof SharedArrayBuffer) { return new Uint8Array(data) }
	throw new TypeError("audio data must be an ArrayBuffer or a typed array")
}

const detachBuffer = (buffer) => {
	try { structuredClone(buffer, { transfer: [ buffer ] }) }
	catch {}
}

const MAX_DECODES = Os.availableParallelism()
let running = 0
const waiting = []

const acquire = () => {
	if (running < MAX_DECODES) {
		running++
		return null
	}
	return new Promise((resolve) => { waiting.push(resolve) })
}

const release = () => {
	const next = waiting.shift()
	if (next) { next() }
	else { running-- }
}

const runDecode = async (bytes, sampleRate, turn) => {
	if (turn) { await turn }
	try {
		return await Decoders.decodeAudio(bytes, { sampleRate, maxFrames: MAX_BUFFER_LENGTH })
	}
	finally {
		release()
	}
}

const decode = async (bytes, sampleRate, { detach = false, shared = false } = {}) => {
	const view = toBytes(bytes)
	const turn = acquire()
	const promise = runDecode(turn ? view.slice() : view, sampleRate, turn)
	if (detach && !(view.buffer instanceof SharedArrayBuffer)) { detachBuffer(view.buffer) }
	const decoded = await promise
	return {
		channels: shared ? decoded.channels.map(toShared) : decoded.channels,
		sampleRate: decoded.sampleRate,
	}
}

const decodeAudio = async (data) => {
	const { channels, sampleRate } = await decode(toBytes(data))
	return { channelData: channels, sampleRate }
}

module.exports = {
	decode,
	decodeAudio,
}

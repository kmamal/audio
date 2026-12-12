const { MAX_CHANNELS } = require('../constants')
const { AudioNode, NodeProcessor } = require('../audio-node')
const { AudioBuffer } = require('../audio-buffer')
const { indexSizeError, notSupportedError } = require('../errors')
const { toUnsignedLong } = require('../validate')
const { defineEventHandlers } = require('../events')
const { sharedFloat32 } = require('../remote/shared')

const SIZES = [ 256, 512, 1024, 2048, 4096, 8192, 16384 ]

// Shared memory so the round trip to the render worker does not copy the event buffers.
const sharedChannels = (count, length) => Array.from({ length: count }, () => sharedFloat32(length))

class AudioProcessingEvent extends Event {
	constructor (type, { playbackTime, inputBuffer, outputBuffer }) {
		super(type)
		this.playbackTime = playbackTime
		this.inputBuffer = inputBuffer
		this.outputBuffer = outputBuffer
	}
}

class ScriptProcessorNode extends AudioNode {
	constructor (context, rawSize = 0, rawInputChannels = 2, rawOutputChannels = 2) {
		const requestedSize = toUnsignedLong(rawSize)
		const numberOfInputChannels = toUnsignedLong(rawInputChannels)
		const numberOfOutputChannels = toUnsignedLong(rawOutputChannels)
		const quantum = context._quantum
		const bufferSize = requestedSize === 0 ? SIZES.find((size) => size >= 4096 && size % quantum === 0) ?? SIZES.find((size) => size % quantum === 0) ?? 1024 : requestedSize
		if (!SIZES.includes(bufferSize)) { throw indexSizeError("bufferSize must be 0 or one of 256, 512, 1024, 2048, 4096, 8192, 16384") }
		if (bufferSize % quantum !== 0) { throw notSupportedError(`bufferSize must be a multiple of the render quantum (${quantum})`) }
		if (numberOfInputChannels > MAX_CHANNELS) { throw indexSizeError("invalid numberOfInputChannels") }
		if (numberOfOutputChannels > MAX_CHANNELS) { throw indexSizeError("invalid numberOfOutputChannels") }
		if (numberOfInputChannels === 0 && numberOfOutputChannels === 0) { throw indexSizeError("numberOfInputChannels and numberOfOutputChannels can not both be zero") }

		super(context, {
			numberOfInputs: 1,
			numberOfOutputs: 1,
			channelCount: Math.max(numberOfInputChannels, 1),
			channelCountMode: 'explicit',
			channelInterpretation: 'speakers',
		})

		this._bufferSize = bufferSize
		this._outputChannels = numberOfOutputChannels
		this._listeners = 0

		this._create('ScriptNodeProcessor', { bufferSize, inputChannels: numberOfInputChannels, outputChannels: numberOfOutputChannels })
	}

	get bufferSize () { return this._bufferSize }

	addEventListener (type, listener, options) {
		super.addEventListener(type, listener, options)
		if (type === 'audioprocess') { this._listen(1) }
	}

	removeEventListener (type, listener, options) {
		super.removeEventListener(type, listener, options)
		if (type === 'audioprocess') { this._listen(-1) }
	}

	_listen (delta) {
		this._listeners = Math.max(this._listeners + delta, 0)
		const live = this._context._liveNodes
		if (this._listeners > 0) { live.add(this) }
		else { live.delete(this) }
	}

	_setChannelCount (count) {
		if (count !== this._channelCount) { throw notSupportedError("ScriptProcessorNode channelCount can not be changed") }
	}

	_setChannelCountMode (mode) {
		if (mode !== 'explicit') { throw notSupportedError("ScriptProcessorNode channelCountMode can not be changed") }
	}

	_onEvent (type, data) {
		if (type !== 'audioprocess') { return }
		const { sampleRate } = this._context
		const inputBuffer = AudioBuffer._fromChannels(data.input, sampleRate)
		const outputBuffer = AudioBuffer._fromChannels(sharedChannels(Math.max(this._outputChannels, 1), this._bufferSize), sampleRate)
		this.dispatchEvent(new AudioProcessingEvent('audioprocess', { playbackTime: data.playbackTime, inputBuffer, outputBuffer }))
		this._ridOwner.send(this, '_pushOutput', [ outputBuffer._channels, data.frame ])
	}
}

class ScriptNodeProcessor extends NodeProcessor {
	constructor (init) {
		super(init)
		const { context, bufferSize, inputChannels, outputChannels } = init
		this._bufferSize = bufferSize
		this._inputChannels = inputChannels
		this._outputChannels = outputChannels
		this._inputBuffer = null
		this._outputQueue = []
		this._position = 0
		this._awaiting = 0
		context._addSideNode(this)
	}

	_pushOutput (channels, frame) {
		this._outputQueue.push({ frame, channels })
		if (this._awaiting > 0) {
			this._awaiting--
			this._context._releaseRender()
		}
	}

	_process (inputs) {
		const context = this._context
		const N = context._quantum
		const input = inputs[0]
		const outCount = Math.max(this._outputChannels, 1)
		const out = this._silence(0, outCount)
		const size = this._bufferSize
		const blockStart = context._frame

		if (this._inputBuffer === null) { this._inputBuffer = sharedChannels(Math.max(this._inputChannels, 1), size) }

		let i = 0
		while (i < N) {
			const take = Math.min(N - i, size - this._position)
			const inputBuffer = this._inputBuffer
			for (let c = 0; c < this._inputChannels; c++) {
				inputBuffer[c].set(input[Math.min(c, input.length - 1)].subarray(i, i + take), this._position)
			}
			this._position += take

			if (this._position >= size) {
				this._position = 0
				const frame = blockStart + i + take + size
				const playbackTime = frame / context.sampleRate
				this._emit('audioprocess', { playbackTime, frame, input: inputBuffer })
				if (context._holdRender !== undefined) {
					this._awaiting++
					context._holdRender()
				}
				this._inputBuffer = sharedChannels(Math.max(this._inputChannels, 1), size)
			}

			this._readOutput(blockStart + i, out, i, take)
			i += take
		}
	}

	_readOutput (frame, out, offset, count) {
		const queue = this._outputQueue
		const size = this._bufferSize
		let done = 0
		while (done < count) {
			const at = frame + done
			while (queue.length > 0 && queue[0].frame + size <= at) { queue.shift() }
			if (queue.length === 0) { return }
			const { frame: start, channels } = queue[0]
			if (start > at) {
				done += Math.min(start - at, count - done)
				continue
			}
			const from = at - start
			const n = Math.min(count - done, size - from)
			if (this._outputChannels > 0) {
				for (let c = 0; c < out.length; c++) { out[c].set(channels[c].subarray(from, from + n), offset + done) }
			}
			done += n
			if (from + n >= size) { queue.shift() }
		}
	}
}

defineEventHandlers(ScriptProcessorNode.prototype, [ 'audioprocess' ])

module.exports = {
	ScriptProcessorNode,
	ScriptNodeProcessor,
	AudioProcessingEvent,
}

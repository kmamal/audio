const { AudioNode, NodeProcessor } = require('../audio-node')
const { invalidStateError } = require('../errors')
const { checkFinite } = require('../validate')
const { queueTask, defineEventHandlers } = require('../events')

const FRAME_EPSILON = 1e-6

const checkWhen = (when) => {
	const value = checkFinite(when, 'when')
	if (value < 0) { throw new RangeError("when must be non-negative") }
	return value
}

const toFrame = (time, sampleRate) => {
	const frame = time * sampleRate
	const rounded = Math.round(frame)
	return Math.abs(frame - rounded) < FRAME_EPSILON ? rounded : frame
}

const SOURCE_OPTIONS = {
	numberOfInputs: 0,
	numberOfOutputs: 1,
	channelCount: 2,
	channelCountMode: 'max',
	channelInterpretation: 'speakers',
}

class AudioScheduledSourceNode extends AudioNode {
	constructor (context, options = {}) {
		super(context, { ...SOURCE_OPTIONS, ...options })
		this._started = false
		this._ended = false
	}

	start (when = 0) {
		if (this._started) { throw invalidStateError("start() may only be called once") }
		const time = checkWhen(when)
		this._started = true
		this._send('start', [ time ])
	}

	stop (when = 0) {
		if (!this._started) { throw invalidStateError("stop() may only be called after start()") }
		const time = checkWhen(when)
		this._send('stop', [ time ])
	}

	_onEvent (type) {
		if (type !== 'ended' || this._ended) { return }
		this._ended = true
		for (const entries of this._outputConnections) {
			for (const entry of entries) { entry.detached = true }
		}
		queueTask(() => { this.dispatchEvent(new Event('ended')) })
	}
}

defineEventHandlers(AudioScheduledSourceNode.prototype, [ 'ended' ])

class ScheduledSourceProcessor extends NodeProcessor {
	constructor (init) {
		super(init)
		this._started = false
		this._ended = false
		this._startFrame = Infinity
		this._stopFrame = Infinity
	}

	start (time) {
		const context = this._context
		this._started = true
		this._startFrame = toFrame(Math.max(time, context.currentTime), context.sampleRate)
		context._activeSources.add(this)
		context._graphChanged()
	}

	stop (time) {
		const context = this._context
		this._stopFrame = toFrame(Math.max(time, context.currentTime), context.sampleRate)
	}

	_finish () {
		if (this._ended) { return }
		this._ended = true
		this._context._activeSources.delete(this)
		this._context._graphChanged()
		this._emit('ended')
		queueTask(() => { this._detach() })
	}

	_detach () {
		for (let o = 0; o < this._outputConnections.length; o++) {
			const entries = this._outputConnections[o]
			this._outputConnections[o] = []
			for (const entry of entries) { this._removeConnection(entry) }
		}
	}

	get _playing () {
		return this._started && !this._ended
	}

	_computeActive () {
		return this._started && !this._ended && this._startFrame < this._context._frame + this._context._quantum
	}
}

module.exports = {
	AudioScheduledSourceNode,
	ScheduledSourceProcessor,
	SOURCE_OPTIONS,
	toFrame,
}

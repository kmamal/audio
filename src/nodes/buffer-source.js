const { AudioScheduledSourceNode, ScheduledSourceProcessor } = require('./scheduled-source')
const { AudioParam, defineParamAccessors } = require('../audio-param')
const { AudioBuffer } = require('../audio-buffer')
const { invalidStateError } = require('../errors')
const { checkFinite } = require('../validate')
const { checkOptions } = require('./options')

const checkNonNegative = (value, name) => {
	const number = checkFinite(value, name)
	if (number < 0) { throw new RangeError(`${name} must be non-negative`) }
	return number
}

class AudioBufferSourceNode extends AudioScheduledSourceNode {
	constructor (context, rawOptions) {
		const options = checkOptions(rawOptions, 'AudioBufferSourceNode')
		super(context)

		this._buffer = null
		this._bufferSet = false
		this._loop = false
		this._loopStart = 0
		this._loopEnd = 0
		if (options.loop !== undefined) { this.loop = options.loop }
		if (options.loopStart !== undefined) { this.loopStart = options.loopStart }
		if (options.loopEnd !== undefined) { this.loopEnd = options.loopEnd }

		this._playbackRate = new AudioParam(context, { name: 'AudioBufferSourceNode.playbackRate', defaultValue: 1, automationRate: 'k-rate', fixedRate: true })
		this._detune = new AudioParam(context, { name: 'AudioBufferSourceNode.detune', defaultValue: 0, automationRate: 'k-rate', fixedRate: true })
		if (options.playbackRate !== undefined) { this.playbackRate.value = options.playbackRate }
		if (options.detune !== undefined) { this.detune.value = options.detune }

		if (options.buffer !== undefined) { this.buffer = options.buffer }
		this._create('AudioBufferSourceProcessor', {
			buffer: this._buffer,
			loop: this._loop,
			loopStart: this._loopStart,
			loopEnd: this._loopEnd,
		})
	}

	_sendLoop () { this._send('_setLoop', [ this._loop, this._loopStart, this._loopEnd ]) }

	get loop () { return this._loop }
	set loop (value) {
		this._loop = Boolean(value)
		this._sendLoop()
	}

	get loopStart () { return this._loopStart }
	set loopStart (value) {
		this._loopStart = checkFinite(value, 'loopStart')
		this._sendLoop()
	}

	get loopEnd () { return this._loopEnd }
	set loopEnd (value) {
		this._loopEnd = checkFinite(value, 'loopEnd')
		this._sendLoop()
	}

	get buffer () { return this._buffer }
	set buffer (buffer) {
		if (buffer !== null && !(buffer instanceof AudioBuffer)) { throw new TypeError("buffer must be an AudioBuffer or null") }
		if (buffer !== null && this._bufferSet) { throw invalidStateError("buffer has already been set") }
		if (buffer !== null) { this._bufferSet = true }
		this._buffer = buffer
		if (buffer !== null && this._started) { buffer._acquire() }
		this._send('_setBuffer', [ buffer ])
	}

	start (when, offset, duration) {
		const startOffset = offset === undefined ? 0 : checkNonNegative(offset, 'offset')
		const startDuration = duration === undefined ? null : checkNonNegative(duration, 'duration')
		if (this._started) { throw invalidStateError("start() may only be called once") }
		const time = when === undefined ? 0 : checkNonNegative(when, 'when')
		this._started = true
		this._buffer?._acquire()
		this._send('start', [ time, startOffset, startDuration ])
	}
}

defineParamAccessors(AudioBufferSourceNode, [ 'playbackRate', 'detune' ])

class AudioBufferSourceProcessor extends ScheduledSourceProcessor {
	constructor (init) {
		super(init)
		this._buffer = init.buffer
		this._loop = init.loop
		this._loopStart = init.loopStart
		this._loopEnd = init.loopEnd
		this._offset = 0
		this._duration = null
		this._position = null
		this._startOffset = 0
		this._elapsed = 0
		this._enteredLoop = false
		this._data = null
	}

	_setLoop (loop, loopStart, loopEnd) {
		this._loop = loop
		this._loopStart = loopStart
		this._loopEnd = loopEnd
	}

	_setBuffer (buffer) {
		this._buffer = buffer
		if (buffer !== null && this._started) { this._data = buffer._channels }
	}

	start (time, offset, duration) {
		this._offset = offset
		this._duration = duration
		super.start(time)
		if (this._buffer !== null) { this._data = this._buffer._channels }
	}

	_process () {
		const context = this._context
		const N = context._quantum
		const buffer = this._buffer
		const data = this._data
		const active = buffer !== null && data !== null && this._started && !this._ended
		const out = this._silence(0, active ? buffer.numberOfChannels : 1)

		if (!this._started || this._ended) { return }

		if (buffer === null || data === null) {
			this._finish()
			return
		}

		const blockStart = context._frame
		const blockEnd = blockStart + N
		if (this._startFrame >= blockEnd) { return }

		if (this._stopFrame <= blockStart || this._stopFrame <= this._startFrame) {
			this._finish()
			return
		}

		const bufferRate = buffer.sampleRate
		const length = buffer.length
		const rate = this.playbackRate._block()[0] * (2 ** (this.detune._block()[0] / 1200))
		const step = rate * bufferRate / context.sampleRate
		const limit = this._duration === null ? Infinity : this._duration * bufferRate

		let loopStart = 0
		let loopEnd = length
		if (this._loop) {
			const start = Math.min(Math.max(this._loopStart * bufferRate, 0), length)
			const end = Math.min(Math.max(this._loopEnd * bufferRate, 0), length)
			if (start < end) {
				loopStart = start
				loopEnd = end
			}
		}
		else {
			this._enteredLoop = false
		}
		const loopLength = loopEnd - loopStart
		const loopStartIndex = Math.floor(loopStart)

		const first = Math.max(Math.ceil(this._startFrame - blockStart), 0)
		const channels = data.length
		let position = this._position
		let elapsed = this._elapsed

		for (let i = first; i < N; i++) {
			if (blockStart + i >= this._stopFrame || elapsed >= limit) {
				this._finish()
				break
			}

			if (position === null) {
				let offset = Math.min(this._offset * bufferRate, length)
				if (this._loop && step >= 0 && offset >= loopEnd) { offset = loopEnd }
				if (this._loop && step < 0 && offset < loopStart) { offset = loopStart }
				this._startOffset = offset
				const lead = Math.min(blockStart + i - this._startFrame, 1)
				position = offset + lead * step
				elapsed = lead * Math.abs(step)
			}

			if (this._loop) {
				if (!this._enteredLoop) {
					const offset = this._startOffset
					if (offset < loopEnd && position >= loopStart) { this._enteredLoop = true }
					if (offset >= loopEnd && position < loopEnd) { this._enteredLoop = true }
				}
				if (this._enteredLoop && loopLength > 0) {
					while (position >= loopEnd) { position -= loopLength }
					while (position < loopStart) { position += loopLength }
				}
			}

			if (position >= 0 && position < length) {
				const i0 = Math.floor(position)
				const frac = position - i0
				let i1 = i0 + 1
				if (this._loop && this._enteredLoop && i1 >= loopEnd) { i1 = loopStartIndex }
				if (i1 < length) {
					for (let c = 0; c < channels; c++) {
						const src = data[c]
						const a = src[i0]
						out[c][i] = a + (src[i1] - a) * frac
					}
				}
				else if (i0 > 0) {
					for (let c = 0; c < channels; c++) {
						const src = data[c]
						const a = src[i0]
						out[c][i] = a + (a - src[i0 - 1]) * frac
					}
				}
				else {
					for (let c = 0; c < channels; c++) { out[c][i] = data[c][i0] }
				}
			}
			else if (!this._loop && ((position >= length && step > 0) || (position < 0 && step < 0))) {
				this._finish()
				break
			}

			position += step
			elapsed += Math.abs(step)
		}

		this._position = position
		this._elapsed = elapsed
	}
}

module.exports = {
	AudioBufferSourceNode,
	AudioBufferSourceProcessor,
}

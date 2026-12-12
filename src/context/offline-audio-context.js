const { MAX_CHANNELS } = require('../constants')
const { BaseAudioContext, ContextRenderer, LOCAL } = require('./base')
const { AudioBuffer } = require('../audio-buffer')
const { invalidStateError, notSupportedError, abortError } = require('../errors')
const { checkFinite, toUnsignedLong } = require('../validate')
const { defineEventHandlers } = require('../events')
const { Transfer } = require('../render/processor')

const BLOCKS_PER_YIELD = 256

class OfflineAudioCompletionEvent extends Event {
	constructor (type, { renderedBuffer }) {
		super(type)
		this.renderedBuffer = renderedBuffer
	}
}

const parseOfflineArgs = (args) => {
	let numberOfChannels
	let length
	let sampleRate
	let renderSizeHint
	let fetch
	let resolve
	let local
	if (args.length === 0) { throw new TypeError("OfflineAudioContext needs options or numberOfChannels, length and sampleRate") }
	if (args.length === 1) {
		const options = args[0]
		if (typeof options !== 'object' || options === null) { throw new TypeError("OfflineAudioContext options must be an object") }
		if (options.sampleRate === undefined) { throw new TypeError("OfflineAudioContext options need a sampleRate") }
		({ numberOfChannels = 1, length = null, sampleRate, renderSizeHint, fetch, resolve, [LOCAL]: local } = options)
	}
	else if (args.length < 3) {
		throw new TypeError("OfflineAudioContext needs numberOfChannels, length and sampleRate")
	}
	else {
		[ numberOfChannels, length, sampleRate ] = args
		length = toUnsignedLong(length)
	}
	numberOfChannels = toUnsignedLong(numberOfChannels)
	if (length !== null) { length = toUnsignedLong(length) }

	if (!Number.isInteger(numberOfChannels) || numberOfChannels < 1 || numberOfChannels > MAX_CHANNELS) {
		throw notSupportedError(`numberOfChannels must be between 1 and ${MAX_CHANNELS}`)
	}
	if (length !== null && (!Number.isInteger(length) || length < 1)) { throw notSupportedError("length must be a positive integer") }
	return { numberOfChannels, length, sampleRate, renderSizeHint, fetch, resolve, local }
}

const offlineChunkFrames = (chunkSize, length, committed, quantum) => {
	if (chunkSize === undefined || chunkSize === null) { return length === null ? quantum : length - committed }
	const frames = Math.ceil(toUnsignedLong(chunkSize) / quantum) * quantum
	if (frames === 0) { throw notSupportedError("chunkSize must be positive") }
	return length === null ? frames : Math.min(frames, length - committed)
}

class OfflineAudioContext extends BaseAudioContext {
	constructor (...args) {
		const { numberOfChannels, length, sampleRate, renderSizeHint, fetch, resolve, local } = parseOfflineArgs(args)
		super({ sampleRate, destination: { channelCount: numberOfChannels, maxChannelCount: numberOfChannels, fixed: true }, renderSizeHint, fetch, resolve, local })

		this._length = length
		this._committed = 0
		this._started = false
		this._closing = null
		this._suspensions = new Set()
		this._renders = 0
		this._held = false
		this._remoteClosed = false

		this._createRenderer('OfflineRenderer', { length })
	}

	get length () { return this._length }

	_onEvent (type, data) {
		if (type !== 'state') {
			super._onEvent(type, data)
			return
		}
		if (data === 'suspended') { this._held = true }
		if (data === 'closed' && this._renders > 0) {
			this._remoteClosed = true
			return
		}
		this._setState(data)
		this._updateAlive()
	}

	_updateAlive () {
		const alive = this._renders > 0 && !this._held
		this._remote.setAlive(this, alive)
	}

	_remoteFailed () { this._setState('closed') }

	startRendering (chunkSize) {
		if (this._state === 'closed' || this._closing !== null) { return Promise.reject(invalidStateError("the OfflineAudioContext is closed")) }
		const length = this._length
		if (length !== null && this._committed >= length) { return Promise.reject(invalidStateError("the whole length has already been rendered")) }

		let frames
		try { frames = offlineChunkFrames(chunkSize, length, this._committed, this._quantum) }
		catch (error) { return Promise.reject(error) }
		this._committed += frames
		const complete = length !== null && this._committed >= length

		if (!this._started) {
			this._started = true
			this._setState('running')
		}

		this._renders++
		this._updateAlive()
		const done = () => {
			this._renders--
			if (this._remoteClosed) {
				this._remoteClosed = false
				this._setState('closed')
			}
			this._updateAlive()
		}
		return this._invoke('render', [ frames ], { ref: false }).then(
			({ channels }) => {
				done()
				const buffer = AudioBuffer._fromChannels(channels, this._sampleRate)
				if (complete && this._closing === null && this._state === 'closed') {
					this.dispatchEvent(new OfflineAudioCompletionEvent('complete', { renderedBuffer: buffer }))
				}
				return buffer
			},
			(error) => {
				done()
				throw error
			},
		)
	}

	suspend (suspendTime) {
		let time
		try { time = checkFinite(suspendTime, 'suspendTime') }
		catch (error) { return Promise.reject(error) }
		if (time < 0) { return Promise.reject(invalidStateError("suspendTime must be non-negative")) }
		const frame = Math.ceil(time * this._sampleRate / this._quantum) * this._quantum
		if (frame < this._frame) { return Promise.reject(invalidStateError("suspendTime is in the past")) }
		if (this._length !== null && frame >= this._length) { return Promise.reject(invalidStateError("suspendTime is beyond the rendering length")) }
		if (this._suspensions.has(frame)) { return Promise.reject(invalidStateError("a suspension is already scheduled at that time")) }
		if (this._state === 'closed' || this._closing !== null) { return Promise.reject(invalidStateError("the OfflineAudioContext is closed")) }

		this._suspensions.add(frame)
		const settled = () => { this._suspensions.delete(frame) }
		const promise = this._invoke('suspend', [ frame ], { ref: false })
		promise.then(settled, settled)
		return promise
	}

	resume () {
		if (this._state === 'closed') { return Promise.reject(invalidStateError("the OfflineAudioContext is closed")) }
		if (!this._started) { return Promise.reject(invalidStateError("rendering has not started")) }
		this._held = false
		this._updateAlive()
		this._send('resume')
		return Promise.resolve()
	}

	close () {
		if (this._state === 'closed' || this._closing !== null) { return Promise.reject(invalidStateError("the OfflineAudioContext is already closed")) }
		this._closing = true
		const apply = () => {
			this._setState('closed')
			this._updateAlive()
		}
		return this._invoke('close').then(apply, apply)
	}
}

defineEventHandlers(OfflineAudioContext.prototype, [ 'complete' ])

class OfflineRenderer extends ContextRenderer {
	constructor (init) {
		super(init)
		this._length = init.length
		this._state = 'suspended'
		this._started = false
		this._rendering = false
		this._closing = null
		this._jobs = []
		this._suspensions = new Map()
		this._resume = null
		this._holds = 0
		this._unhold = null
	}

	_setState (state) {
		if (this._state === state || this._state === 'closed') { return }
		this._state = state
		if (state === 'closed') { this._markClosed() }
		this._emit('state', state)
	}

	_holdRender () { this._holds++ }

	_releaseRender () {
		if (--this._holds > 0 || this._unhold === null) { return }
		const unhold = this._unhold
		this._unhold = null
		unhold()
	}

	render (frames) {
		if (!this._started) {
			this._started = true
			this._setState('running')
		}
		return new Promise((resolve, reject) => {
			this._jobs.push({ frames, resolve, reject })
			this._drain()
		}).then((channels) => new Transfer({ channels }, channels.map((channel) => channel.buffer)))
	}

	_drain () {
		if (this._rendering || this._jobs.length === 0) { return }
		this._rendering = true
		const job = this._jobs[0]
		this._renderJob(job).then(
			(channels) => {
				this._jobs.shift()
				this._rendering = false
				job.resolve(channels)
				if (job.finish !== undefined) { job.finish() }
				if (this._closing === null && this._length !== null && this._frame >= this._length) { this._setState('closed') }
				this._drain()
			},
			(error) => {
				this._jobs.shift()
				this._rendering = false
				job.reject(error)
				if (job.finish !== undefined) { job.finish() }
				this._drain()
			},
		)
	}

	async _renderJob (job) {
		const channels = this._destination._channelCount
		const quantum = this._quantum
		const start = this._frame
		const end = start + job.frames
		const output = Array.from({ length: channels }, () => new Float32Array(job.frames))

		let rendered = 0
		while (this._frame < end) {
			if (this._closing !== null) { throw abortError("the OfflineAudioContext was closed") }

			const suspension = this._suspensions.get(this._frame)
			if (suspension !== undefined) {
				this._suspensions.delete(this._frame)
				this._setState('suspended')
				suspension.resolve()
				await new Promise((resolve) => { this._resume = resolve })
				this._resume = null
				if (this._closing !== null) { throw abortError("the OfflineAudioContext was closed") }
				this._setState('running')
			}

			const frame = this._frame
			const block = this._renderBlock()
			const count = Math.min(quantum, end - frame)
			for (let c = 0; c < channels; c++) {
				const src = block[c]
				if (src) { output[c].set(count === src.length ? src : src.subarray(0, count), frame - start) }
			}

			if (this._holds > 0) {
				await new Promise((resolve) => { this._unhold = resolve })
			}

			if (++rendered % BLOCKS_PER_YIELD === 0) {
				await new Promise((resolve) => { setImmediate(resolve) })
			}
		}

		return output
	}

	suspend (frame) {
		return new Promise((resolve, reject) => { this._suspensions.set(frame, { resolve, reject }) })
	}

	resume () {
		if (this._state !== 'suspended') { return }
		if (this._resume !== null) { this._resume() }
	}

	close () {
		if (this._state === 'closed' || this._closing !== null) { return Promise.resolve() }
		const closed = new Promise((resolve) => { this._closing = resolve })

		const queued = this._jobs.splice(this._rendering ? 1 : 0)
		for (const job of queued) { job.reject(abortError("the OfflineAudioContext was closed")) }

		for (const { reject } of this._suspensions.values()) { reject(invalidStateError("the OfflineAudioContext was closed")) }
		this._suspensions.clear()

		const finish = () => {
			this._setState('closed')
			this._closing()
		}

		if (this._rendering) {
			this._jobs[0].finish = finish
			if (this._resume !== null) { this._resume() }
		}
		else {
			finish()
		}

		return closed
	}

	_dispose () { this.close() }
}

module.exports = {
	OfflineAudioContext,
	OfflineRenderer,
	OfflineAudioCompletionEvent,
	parseOfflineArgs,
	offlineChunkFrames,
}

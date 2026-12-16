const { _reserveAudioFeedPlayer } = require('@kmamal/media-elements')
const { BaseAudioContext, ContextRenderer, LOCAL } = require('./base')
const { findDevice } = require('../sink/sdl')
const { RenderDriver } = require('./render-driver')
const { SinkManager } = require('./sink-manager')
const { invalidStateError, notFoundError } = require('../errors')
const { checkFinite } = require('../validate')
const { defineEventHandlers, queueTask } = require('../events')
const { loadHostSDL, preferredSampleRate } = require('../sdl')
const { CLOCK } = require('./clock')
const { AudioRenderCapacity } = require('./render-capacity')
const { AudioPlaybackStats } = require('./playback-stats')
const { MediaStreamAudioSourceNode, MediaStreamTrackAudioSourceNode, MediaStreamAudioDestinationNode, MediaElementAudioSourceNode } = require('../nodes/media-nodes')

const DEFAULT_SAMPLE_RATE = 48000
const MAX_DEVICE_CHANNELS = 8
const CAPTURE = Symbol('capture')

const LATENCY_HINTS = {
	interactive: { buffered: 512, lead: 0.1 },
	balanced: { buffered: 2048, lead: 0.15 },
	playback: { buffered: 4096, lead: 0.25 },
}

const nextPowerOfTwo = (x) => 2 ** Math.ceil(Math.log2(Math.max(x, 1)))

const resolveLatency = (hint, sampleRate) => {
	if (hint === undefined || hint === null) { return { ...LATENCY_HINTS.interactive, adaptive: true } }
	if (typeof hint === 'string') {
		const entry = LATENCY_HINTS[hint]
		if (!entry) { throw new TypeError("latencyHint must be 'interactive', 'balanced', 'playback' or a number of seconds") }
		return { ...entry, adaptive: true }
	}
	const seconds = checkFinite(hint, 'latencyHint')
	if (seconds < 0) { throw new RangeError("latencyHint must be non-negative") }
	const buffered = Math.min(Math.max(nextPowerOfTwo(seconds * sampleRate), 256), 8192)
	return { buffered, lead: Math.max(seconds * 2, 0.05), adaptive: false }
}

const normalizeSinkId = (sinkId) => {
	if (typeof sinkId === 'string') { return sinkId }
	if (typeof sinkId === 'object' && sinkId !== null && sinkId.type === 'none') { return { type: 'none' } }
	throw new TypeError("sinkId must be a string or { type: 'none' }")
}

const defaultSampleRate = (sinkId) => {
	if (typeof sinkId !== 'string') { return DEFAULT_SAMPLE_RATE }
	const device = lookupDevice(sinkId)
	if (device === undefined) { return DEFAULT_SAMPLE_RATE }
	return preferredSampleRate('playback', device) ?? DEFAULT_SAMPLE_RATE
}

const lookupDevice = (sinkId) => {
	if (typeof sinkId === 'object') { return undefined }
	try { return findDevice(sinkId) }
	catch { return undefined }
}

class AudioContext extends BaseAudioContext {
	constructor (rawOptions = {}) {
		const options = rawOptions === null ? {} : rawOptions
		if (typeof options !== 'object') { throw new TypeError("AudioContext options must be an object") }

		const sinkId = options.sinkId === undefined ? '' : normalizeSinkId(options.sinkId)
		const sampleRate = options.sampleRate === undefined ? defaultSampleRate(sinkId) : options.sampleRate
		super({ sampleRate, destination: { channelCount: 2, maxChannelCount: MAX_DEVICE_CHANNELS }, renderSizeHint: options.renderSizeHint, fetch: options.fetch, resolve: options.resolve, local: options[LOCAL] })

		const latency = resolveLatency(options.latencyHint, this._sampleRate)
		this._buffered = latency.buffered
		this._sinkId = sinkId
		this._requestedSinkId = sinkId
		this._target = 'suspended'
		this._sinkSeq = 0
		this._sinkKind = 'unknown'
		this._sinkChanges = new Set()
		this._feedIds = new Set()
		this._capture = options[CAPTURE] ?? null
		this._onCapture = null

		if (typeof sinkId === 'string') { loadHostSDL() }
		this._createRenderer('RealtimeRenderer', { latencyHint: options.latencyHint, sinkId, device: lookupDevice(sinkId), capture: this._capture })
		this._send('_openSink')

		if (this._capture === null) { this.resume().catch(() => {}) }
	}

	get baseLatency () { return Math.max(this._buffered, this._quantum) / this._sampleRate }

	get outputLatency () { return this._clock[CLOCK.OUTPUT_LATENCY] }

	get sinkId () { return this._sinkId }

	get renderCapacity () {
		if (this._renderCapacity === undefined) { this._renderCapacity = new AudioRenderCapacity(this) }
		return this._renderCapacity
	}

	get playbackStats () {
		if (this._playbackStats === undefined) { this._playbackStats = new AudioPlaybackStats(this) }
		return this._playbackStats
	}

	getOutputTimestamp () {
		return {
			contextTime: Math.max(this.currentTime - this.outputLatency, 0),
			performanceTime: performance.now(),
		}
	}

	_applyState (state) {
		const changed = super._applyState(state)
		if (changed) { this._updateAlive() }
		return changed
	}

	_updateAlive () {
		const running = this._state === 'running'
		this._remote.setAlive(this, running, running && this._sinkKind !== 'null')
	}

	_remoteFailed (error) {
		if (this._state === 'closed') { return }
		const event = new Event('error')
		event.error = error
		event.message = error.message
		this.dispatchEvent(event)
		this._target = 'closed'
		this._setState('closed')
	}

	_onEvent (type, data) {
		if (type === 'captured' || type === 'captureSuspended') {
			this._onCapture?.(type, data)
			return
		}
		if (type !== 'sink') {
			super._onEvent(type, data)
			return
		}
		if (data.seq !== this._sinkSeq) { return }
		this._sinkKind = data.kind
		if (data.error) { this._dispatchSinkError(data.error) }
		if (JSON.stringify(data.sinkId) !== JSON.stringify(this._requestedSinkId)) {
			this._sinkId = data.sinkId
			this._requestedSinkId = data.sinkId
		}
		this._updateAlive()
	}

	_dispatchSinkError (message) {
		queueTask(() => {
			if (this._target === 'closed') { return }
			this.dispatchEvent(Object.assign(new Event('error'), { message, error: notFoundError(message) }))
		})
	}

	setSinkId (sinkId) {
		let normalized
		try { normalized = normalizeSinkId(sinkId) }
		catch (error) { return Promise.reject(error) }
		if (this._target === 'closed') { return Promise.reject(invalidStateError("the AudioContext is closed")) }
		if (JSON.stringify(normalized) === JSON.stringify(this._sinkId)) { return Promise.resolve() }

		const device = lookupDevice(normalized)
		if (typeof normalized === 'string' && device === undefined) {
			return Promise.reject(notFoundError(`no playback device matches ${normalized}`))
		}

		const seq = ++this._sinkSeq
		const wasRunning = this._target === 'running'
		this._requestedSinkId = normalized
		const changed = () => {
			if (wasRunning) {
				queueTask(() => {
					if (this._applyState('suspended')) { this.dispatchEvent(new Event('statechange')) }
				})
			}
			this._sinkId = normalized
			queueTask(() => { this.dispatchEvent(new Event('sinkchange')) })
			if (wasRunning) {
				queueTask(() => {
					if (this._target === 'running' && this._applyState('running')) { this.dispatchEvent(new Event('statechange')) }
				})
			}
		}

		const pending = {}
		this._sinkChanges.add(pending)
		return new Promise((resolve, reject) => {
			pending.reject = reject
			if (typeof normalized === 'string') { loadHostSDL() }
			this._invoke('_useSink', [ normalized, device, seq ]).then(
				() => {
					if (!this._sinkChanges.delete(pending)) { return }
					resolve()
					changed()
				},
				(error) => { if (this._sinkChanges.delete(pending)) { reject(error) } },
			)
		})
	}

	_playFeed (feed, id) {
		if (this._target === 'closed' || this._feedIds.has(id)) { return }
		this._feedIds.add(id)
		_reserveAudioFeedPlayer(feed)
		this._send('_playFeed', [ feed, id ])
	}

	_stopFeed (id) {
		if (!this._feedIds.delete(id)) { return }
		this._send('_stopFeed', [ id ])
	}

	createMediaElementSource (mediaElement) { return new MediaElementAudioSourceNode(this, { mediaElement }) }
	createMediaStreamSource (mediaStream) { return new MediaStreamAudioSourceNode(this, { mediaStream }) }
	createMediaStreamTrackSource (mediaStreamTrack) { return new MediaStreamTrackAudioSourceNode(this, { mediaStreamTrack }) }
	createMediaStreamDestination () { return new MediaStreamAudioDestinationNode(this) }

	_invokeState (method, state) {
		return new Promise((resolve) => {
			const settle = () => {
				queueTask(() => {
					resolve()
					this._setState(state)
				})
			}
			this._invoke(method).then(settle, settle)
		})
	}

	resume () {
		if (this._target === 'closed') { return Promise.reject(invalidStateError("the AudioContext is closed")) }
		this._target = 'running'
		return this._invokeState('resume', 'running')
	}

	suspend () {
		if (this._target === 'closed') { return Promise.reject(invalidStateError("the AudioContext is closed")) }
		this._target = 'suspended'
		return this._invokeState('suspend', 'suspended')
	}

	close () {
		if (this._target === 'closed') { return Promise.reject(invalidStateError("the AudioContext is already closed")) }
		this._target = 'closed'
		for (const pending of this._sinkChanges) { pending.reject(invalidStateError("the AudioContext is closed")) }
		this._sinkChanges.clear()
		return this._invokeState('close', 'closed')
	}
}

defineEventHandlers(AudioContext.prototype, [ 'sinkchange', 'error' ])

class RealtimeRenderer extends ContextRenderer {
	constructor (init) {
		super(init)
		const latency = resolveLatency(init.latencyHint, this._sampleRate)
		this._target = 'suspended'
		this._sinkId = init.sinkId
		this._sinkSeq = 0
		this._sinkError = null
		this._driver = new RenderDriver({
			quantum: this._quantum,
			sampleRate: this._sampleRate,
			clock: this._clock,
			render: () => this._renderBlock(),
			outputLatency: () => this.outputLatency,
		}, latency)
		this._sinks = new SinkManager({
			sampleRate: this._sampleRate,
			driver: this._driver,
			channels: () => this._destination._channelCount,
			target: () => this._target,
			onReport: () => { this._reportSink() },
			onFallBack: (error) => {
				if (error !== null) { this._sinkError = error }
				this._sinkId = ''
			},
			onCapture: (type, data) => { this._emit(type, data) },
		}, { sinkId: init.sinkId, buffered: latency.buffered, capture: init.capture, device: init.device })
	}

	get outputLatency () { return this._sinks.outputLatency }

	_feedLatency () { return this.outputLatency }

	_openSink () { this._sinks.open() }

	_reportSink () {
		const error = this._sinkError
		this._sinkError = null
		this._emit('sink', { kind: this._sinks.kind, sinkId: this._sinkId, seq: this._sinkSeq, error })
	}

	_onDestinationChannelsChanged () { this._sinks.reopen() }

	_captureSegment (segment) { this._sinks.sink?.addSegment?.(segment) }
	_captureSuspend (frame) { this._sinks.sink?.suspendAt?.(frame) }
	_captureResume (frame) { this._sinks.sink?.release?.(frame) }

	_useSink (sinkId, device, seq) {
		this._sinkId = sinkId
		this._sinkSeq = seq
		this._sinks.use(sinkId, device)
	}

	resume () {
		if (this._target === 'closed') { return }
		this._target = 'running'
		this._driver.start()
	}

	suspend () {
		if (this._target === 'closed') { return }
		this._target = 'suspended'
		this._driver.stop()
	}

	close () {
		if (this._target === 'closed') { return }
		this._target = 'closed'
		this._driver.stop()
		this._sinks.close()
		this._markClosed()
	}

	_dispose () { this.close() }
}

module.exports = {
	AudioContext,
	RealtimeRenderer,
	normalizeSinkId,
	lookupDevice,
	CAPTURE,
}

const { RENDER_QUANTUM, MAX_RENDER_QUANTUM_SECONDS } = require('../constants')
const { AudioBuffer, checkSampleRate } = require('../audio-buffer')
const { AudioListener } = require('../audio-listener')
const { PeriodicWave } = require('../periodic-wave')
const { AudioWorklet, getRemoteProcessors, loadModule, snapshotRegistry } = require('../worklet')
const { decode } = require('../decode')
const { sharedFloat64 } = require('../remote/shared')
const { getClient } = require('../remote/client')
const { checkFetch, checkResolve } = require('../config')
const { CLOCK, CLOCK_SLOTS } = require('./clock')
const { HRTFDatabase } = require('../dsp/hrtf')
const { encodingError, indexSizeError, notSupportedError } = require('../errors')
const { toUnsignedLong } = require('../validate')
const { defineEventHandlers, queueTask } = require('../events')
const { releasePorts } = require('../port')
const { FeedMixer } = require('../media/feed-mixer')
const { registerContext } = require('../nodes/options')
const { Processor } = require('../render/processor')

const { AudioDestinationNode } = require('../nodes/destination')
const { GainNode } = require('../nodes/gain')
const { DelayNode } = require('../nodes/delay')
const { AudioBufferSourceNode } = require('../nodes/buffer-source')
const { OscillatorNode } = require('../nodes/oscillator')
const { ConstantSourceNode } = require('../nodes/constant-source')
const { BiquadFilterNode } = require('../nodes/biquad-filter')
const { IIRFilterNode } = require('../nodes/iir-filter')
const { WaveShaperNode } = require('../nodes/wave-shaper')
const { DynamicsCompressorNode } = require('../nodes/dynamics-compressor')
const { ConvolverNode } = require('../nodes/convolver')
const { ChannelSplitterNode } = require('../nodes/channel-splitter')
const { ChannelMergerNode } = require('../nodes/channel-merger')
const { StereoPannerNode } = require('../nodes/stereo-panner')
const { PannerNode } = require('../nodes/panner')
const { AnalyserNode } = require('../nodes/analyser')
const { ScriptProcessorNode } = require('../nodes/script-processor')
const { renderPlan } = require('../graph')

const LOCAL = Symbol('local')

const resolveRenderQuantum = (hint, sampleRate) => {
	if (hint === undefined || hint === 'default' || hint === 'hardware') { return RENDER_QUANTUM }
	if (typeof hint === 'string') { throw new TypeError("renderSizeHint must be 'default', 'hardware' or a number of frames") }
	const size = toUnsignedLong(hint)
	if (size < 1 || size > Math.floor(MAX_RENDER_QUANTUM_SECONDS * sampleRate)) {
		throw notSupportedError(`renderSizeHint must be between 1 and ${MAX_RENDER_QUANTUM_SECONDS} seconds of frames`)
	}
	return size
}

class BaseAudioContext extends EventTarget {
	constructor ({ sampleRate, destination, renderSizeHint, fetch, resolve, local }) {
		super()
		registerContext(this)
		this._fetch = checkFetch(fetch)
		this._resolve = checkResolve(resolve)
		this._sampleRate = checkSampleRate(sampleRate)
		this._quantum = resolveRenderQuantum(renderSizeHint, this._sampleRate)
		this._clock = sharedFloat64(CLOCK_SLOTS)
		this._remote = getClient(local)
		this._state = 'suspended'
		this._audioWorklet = null
		this._sharedHRTF = false
		this._sharedWaves = null
		this._liveNodes = new Set()
		this._ports = new Set()
		this._destinationOptions = destination
		this._destination = null
		this._listener = null
	}

	_createRenderer (cls, init) {
		this._remote.create(this, cls, { ...init, sampleRate: this._sampleRate, quantum: this._quantum, clock: this._clock })
		this._destination = new AudioDestinationNode(this, this._destinationOptions)
		this._listener = new AudioListener(this)
	}

	_send (name, args = []) { this._remote.send(this, name, args) }

	_invoke (method, args = [], options = {}) {
		return this._remote.request('invoke', { target: this, method, args }, [], options)
	}

	get _frame () { return this._clock[CLOCK.FRAME] }
	get _blockId () { return this._clock[CLOCK.BLOCK_ID] }

	get destination () { return this._destination }
	get listener () { return this._listener }
	get sampleRate () { return this._sampleRate }
	get renderQuantumSize () { return this._quantum }
	get currentTime () { return this._frame / this._sampleRate }
	get state () { return this._state }

	get audioWorklet () {
		if (this._audioWorklet === null) { this._audioWorklet = new AudioWorklet(this) }
		return this._audioWorklet
	}

	_onEvent (type, data) {
		if (type === 'processorRegistered') { getRemoteProcessors(this).set(data.name, { descriptors: data.descriptors }) }
	}

	_applyState (state) {
		if (this._state === state || this._state === 'closed') { return false }
		this._state = state
		if (state === 'closed') {
			releasePorts(this)
			this._liveNodes.clear()
		}
		return true
	}

	_setState (state) {
		if (!this._applyState(state)) { return }
		queueTask(() => { this.dispatchEvent(new Event('statechange')) })
	}

	_prepareHRTF () {
		if (this._sharedHRTF) { return }
		this._sharedHRTF = true
		this._send('_adoptHRTF', [ HRTFDatabase.for(this._sampleRate)._shared() ])
	}

	_prepareWave (type, wave) {
		if (this._sharedWaves === null) { this._sharedWaves = new Set() }
		if (this._sharedWaves.has(type)) { return }
		this._sharedWaves.add(type)
		this._send('_adoptBasicWave', [ type, wave._getTables() ])
	}

	createBuffer (numberOfChannels, length, sampleRate) {
		return new AudioBuffer({ numberOfChannels, length, sampleRate })
	}

	createBufferSource () { return new AudioBufferSourceNode(this) }
	createConstantSource () { return new ConstantSourceNode(this) }
	createOscillator () { return new OscillatorNode(this) }
	createGain () { return new GainNode(this) }
	createDelay (maxDelayTime = 1) { return new DelayNode(this, { maxDelayTime }) }
	createBiquadFilter () { return new BiquadFilterNode(this) }
	createIIRFilter (feedforward, feedback) { return new IIRFilterNode(this, { feedforward, feedback }) }
	createWaveShaper () { return new WaveShaperNode(this) }
	createDynamicsCompressor () { return new DynamicsCompressorNode(this) }
	createConvolver () { return new ConvolverNode(this) }
	createChannelSplitter (numberOfOutputs = 6) { return new ChannelSplitterNode(this, { numberOfOutputs }) }
	createChannelMerger (numberOfInputs = 6) { return new ChannelMergerNode(this, { numberOfInputs }) }
	createStereoPanner () { return new StereoPannerNode(this) }
	createPanner () { return new PannerNode(this) }
	createAnalyser () { return new AnalyserNode(this) }

	createScriptProcessor (bufferSize = 0, numberOfInputChannels = 2, numberOfOutputChannels = 2) {
		return new ScriptProcessorNode(this, bufferSize, numberOfInputChannels, numberOfOutputChannels)
	}

	createPeriodicWave (real, imag, constraints = {}) {
		if (real === undefined || imag === undefined) { throw new TypeError("createPeriodicWave() needs real and imag arrays") }
		if (real.length !== imag.length) { throw indexSizeError("real and imag must have the same length") }
		return new PeriodicWave(this, { real, imag, disableNormalization: Boolean(constraints.disableNormalization) })
	}

	decodeAudioData (audioData, successCallback, errorCallback) {
		const promise = (async () => {
			if (!(audioData instanceof ArrayBuffer)) { throw new TypeError("decodeAudioData() needs an ArrayBuffer") }
			if (audioData.detached) { throw new DOMException("the ArrayBuffer is detached", 'DataCloneError') }

			let decoded
			try {
				decoded = await decode(new Uint8Array(audioData), this._sampleRate, { detach: true })
			}
			catch (error) {
				throw encodingError(error.message)
			}

			return AudioBuffer._fromChannels(decoded.channels, this._sampleRate)
		})()

		if (typeof successCallback === 'function' || typeof errorCallback === 'function') {
			promise.then(
				(buffer) => { if (typeof successCallback === 'function') { successCallback(buffer) } },
				(error) => { if (typeof errorCallback === 'function') { errorCallback(error) } },
			)
		}

		return promise
	}
}

defineEventHandlers(BaseAudioContext.prototype, [ 'statechange' ])

class ContextRenderer extends Processor {
	constructor ({ sampleRate, quantum, clock }) {
		super()
		this._sampleRate = sampleRate
		this._quantum = quantum
		this._clock = clock
		this._closed = false
		this._activeSources = new Set()
		this._sideNodes = new Set()
		this._graphDirty = true
		this._order = []
		this._feedback = []
		this._ports = new Set()
		this._feeds = new FeedMixer(this)
		this._destination = null
		this._listener = null
	}

	_ready () {
		this._fetchText = (href) => this._host.hostRequest('fetchText', { href, context: this._rid })
	}

	get _frame () { return this._clock[CLOCK.FRAME] }
	set _frame (frame) { this._clock[CLOCK.FRAME] = frame }

	get _blockId () { return this._clock[CLOCK.BLOCK_ID] }
	set _blockId (id) { this._clock[CLOCK.BLOCK_ID] = id }

	get sampleRate () { return this._sampleRate }
	get currentTime () { return this._frame / this._sampleRate }
	get listener () { return this._listener }

	_markClosed () {
		if (this._closed) { return }
		this._closed = true
		releasePorts(this)
		this._feeds.close()
	}

	_graphChanged () { this._graphDirty = true }

	_adoptHRTF (parts) { HRTFDatabase.adopt(this._sampleRate, parts) }

	_adoptBasicWave (type, tables) { PeriodicWave._adoptBasic(type, tables) }

	_addSideNode (node) {
		this._sideNodes.add(new WeakRef(node))
		this._graphChanged()
	}

	_liveSideNodes () {
		const nodes = []
		for (const ref of this._sideNodes) {
			const node = ref.deref()
			if (node === undefined) { this._sideNodes.delete(ref) }
			else { nodes.push(node) }
		}
		return nodes
	}

	_updateGraph () {
		this._graphDirty = false
		const plan = renderPlan([ this._destination, ...this._activeSources ], this._liveSideNodes())
		this._order = plan.order
		this._feedback = plan.feedback
	}

	_live (entry) {
		if (!(entry instanceof WeakRef)) { return entry }
		const node = entry.deref()
		if (node === undefined) { this._graphDirty = true }
		return node
	}

	_renderBlock () {
		if (this._graphDirty) { this._updateGraph() }
		this._blockId++
		for (const entry of this._order) { this._live(entry)?._renderQuantum() }
		for (const entry of this._feedback) { this._live(entry)?._writeFeedback() }
		const output = this._destination._rendered
		this._frame += this._quantum
		return this._feeds.mixInto(output)
	}

	_feedLatency () { return 0 }

	_playFeed (feed, id) {
		if (this._closed) { return }
		this._feeds.play(feed, id)
	}

	_stopFeed (id) { this._feeds.stop(id) }

	_shareFeed (feed, id) {
		if (this._closed) { return null }
		return this._feeds.share(feed, id)
	}

	async addModule (source, port) {
		await loadModule(this, source, port)
		return snapshotRegistry(this)
	}
}


module.exports = {
	BaseAudioContext,
	ContextRenderer,
	LOCAL,
}

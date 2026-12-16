const { MediaStream, MediaStreamTrack } = require('@kmamal/media-elements')
const Decoders = require('@kmamal/media-decoders')
const { AudioNode, NodeProcessor } = require('../audio-node')
const { invalidStateError } = require('../errors')
const { applyChannelOptions, checkOptions } = require('./options')
const { copyChannel, makeChannels, zeroChannels } = require('../mixing')
const { checkFree, takeFeed, feedId, reserveShared } = require('../media/feeds')
const { StreamReader } = require('../media/stream-reader')


const MAX_FEED_CHANNELS = 8

const destinationFeeds = new FinalizationRegistry((feed) => { feed.destroy() })

const checkAudioContext = (context) => {
	const { AudioContext } = require('../context/audio-context')
	if (!(context instanceof AudioContext)) { throw new TypeError("context must be an AudioContext") }
}

class MediaElementAudioSourceNode extends AudioNode {
	constructor (context, rawOptions) {
		checkAudioContext(context)
		const options = checkOptions(rawOptions, 'MediaElementAudioSourceNode')
		const element = options.mediaElement
		if (!element || typeof element.captureStream !== 'function') { throw new TypeError("mediaElement must be an HTMLMediaElement") }
		const [ track ] = element.captureStream().getAudioTracks()
		const feed = { feed: track.feed, control: track.control, id: feedId(track.feed) }
		checkFree(feed.feed)
		super(context, { numberOfInputs: 0, numberOfOutputs: 1 })
		this._element = element
		takeFeed(feed.feed)
		reserveShared(context, feed, feed.id)
		this._create('MediaElementSourceProcessor', { feed })
	}

	get mediaElement () { return this._element }
}

class MediaElementSourceProcessor extends NodeProcessor {
	constructor (init) {
		super(init)
		const { feed } = init
		this._source = this._context._shareFeed(feed, feed.id)
		this._gain = NaN
	}

	_computeActive () { return true }

	_process () {
		const channels = this._source.render(this._context)
		const out = this._setOutputChannels(0, channels.length)
		const to = this._source.gain
		const from = Number.isNaN(this._gain) ? to : this._gain
		this._gain = to
		if (from === 1 && to === 1) {
			for (let c = 0; c < channels.length; c++) { copyChannel(out[c], channels[c]) }
			return
		}
		for (let c = 0; c < channels.length; c++) {
			const input = channels[c]
			const output = out[c]
			const step = (to - from) / input.length
			for (let i = 0; i < input.length; i++) { output[i] = input[i] * (from + step * (i + 1)) }
		}
	}
}

class TrackSourceNode extends AudioNode {
	constructor (context, track) {
		super(context, { numberOfInputs: 0, numberOfOutputs: 1 })
		this._track = track
		if (track.feed === null || track._source instanceof MediaStreamAudioDestinationNode) { return }
		reserveShared(context, track, feedId(track.feed))
	}
}

class TrackSourceProcessor extends NodeProcessor {
	constructor (init) {
		super(init)
		const { track } = init
		this._track = track
		this._source = null
		this._silentChannels = makeChannels(1)
		if (track.feed === null || typeof track._source?._renderTrack === 'function') { return }
		this._source = this._context._shareFeed(track, track._feedId ?? feedId(track.feed))
	}

	get _breaksCycles () { return this._localSource() !== null }

	_localSource () {
		const source = this._track._source
		return source instanceof StreamDestinationProcessor && source._context === this._context ? source : null
	}

	_predecessors () {
		const source = this._localSource()
		return source === null ? [] : [ source ]
	}

	_computeActive () {
		if (this._source !== null) { return true }
		return this._track.readyState === 'live' && this._track.enabled
	}

	_trackChannels () {
		const context = this._context
		const track = this._track
		const channels = this._source?.render(context)
		if (track.readyState === 'live' && track.enabled) {
			if (channels !== undefined) { return channels }
			if (track._source !== null) { return track._source._renderTrack(context, track) }
		}
		if (this._silentChannels[0].length !== context._quantum) { this._silentChannels = makeChannels(1, context._quantum) }
		zeroChannels(this._silentChannels)
		return this._silentChannels
	}

	_process () {
		const channels = this._trackChannels()
		const out = this._setOutputChannels(0, channels.length)
		for (let c = 0; c < channels.length; c++) { copyChannel(out[c], channels[c]) }
	}
}

const firstAudioTrack = (stream) => {
	if (!(stream instanceof MediaStream)) { throw new TypeError("mediaStream must be a MediaStream") }
	const tracks = stream.getAudioTracks()
	if (tracks.length === 0) { throw invalidStateError("the MediaStream has no audio tracks") }
	return tracks.slice().sort((a, b) => a.id < b.id ? -1 : 1)[0]
}

class MediaStreamAudioSourceNode extends TrackSourceNode {
	constructor (context, rawOptions) {
		checkAudioContext(context)
		const options = checkOptions(rawOptions, 'MediaStreamAudioSourceNode')
		const stream = options.mediaStream
		const track = firstAudioTrack(stream)
		super(context, track)
		this._stream = stream
		this._create('TrackSourceProcessor', { track })
	}

	get mediaStream () { return this._stream }
}

class MediaStreamTrackAudioSourceNode extends TrackSourceNode {
	constructor (context, rawOptions) {
		checkAudioContext(context)
		const options = checkOptions(rawOptions, 'MediaStreamTrackAudioSourceNode')
		const track = options.mediaStreamTrack
		if (!(track instanceof MediaStreamTrack)) { throw new TypeError("mediaStreamTrack must be a MediaStreamTrack") }
		if (track.kind !== 'audio') { throw invalidStateError("the MediaStreamTrack is not an audio track") }
		super(context, track)
		this._create('TrackSourceProcessor', { track })
	}
}

class MediaStreamAudioDestinationNode extends AudioNode {
	constructor (context, rawOptions) {
		checkAudioContext(context)
		const options = checkOptions(rawOptions, 'MediaStreamAudioDestinationNode')
		super(context, { numberOfInputs: 1, numberOfOutputs: 0, channelCount: 2, channelCountMode: 'explicit' })
		const owned = Decoders.createAudioFeed()
		destinationFeeds.register(this, owned)
		const feed = owned.buffer
		this._track = MediaStreamTrack._create({ kind: 'audio', label: 'MediaStreamAudioDestinationNode', source: this, feed })
		this._stream = new MediaStream([ this._track ])
		applyChannelOptions(this, options)
		this._create('StreamDestinationProcessor', { feed })
		this._send('_adoptTrack', [ this._track ])
	}

	get stream () { return this._stream }
}

class StreamDestinationProcessor extends NodeProcessor {
	constructor (init) {
		super(init)
		this._feed = init.feed
		this._writer = null
		this._rendered = this._inputMixes[0]
		this._readers = new Map()
		this._tracks = new Set()
		this._context._addSideNode(this)
	}

	_adoptTrack () {}

	_process (inputs) {
		this._rendered = inputs[0]
		for (const [ context, reader ] of this._readers) {
			if (!reader.write(inputs[0])) { this._readers.delete(context) }
		}
		if (this._feed === null) { return }
		if (this._writer === null) {
			try { this._writer = Decoders.createAudioFeedWriter(this._feed, { sampleRate: this._context.sampleRate }) }
			catch (error) {
				if (error.code !== 'ERR_FEED_DESTROYED') { throw error }
				this._feed = null
				return
			}
		}
		this._writer.write(inputs[0].length > MAX_FEED_CHANNELS ? inputs[0].slice(0, MAX_FEED_CHANNELS) : inputs[0])
	}

	onTrackAdded (track) { this._tracks.add(track) }

	onTrackStopped (track) {
		this._tracks.delete(track)
		if (this._tracks.size > 0 || this._feed === null) { return }
		this._feed = null
		this._writer?.end()
		this._writer = null
	}

	_renderTrack (context) {
		if (context === this._context) { return this._rendered }
		let reader = this._readers.get(context)
		if (reader === undefined) {
			reader = new StreamReader(this._context, context)
			this._readers.set(context, reader)
		}
		return reader.read(context)
	}
}

module.exports = {
	MediaElementAudioSourceNode,
	MediaElementSourceProcessor,
	MediaStreamAudioSourceNode,
	MediaStreamTrackAudioSourceNode,
	TrackSourceProcessor,
	MediaStreamAudioDestinationNode,
	StreamDestinationProcessor,
}

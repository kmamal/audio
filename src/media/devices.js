const { MediaStream, MediaStreamTrack, _endMediaStreamTrack } = require('@kmamal/media-elements')
const { notFoundError, notSupportedError, abortError } = require('../errors')
const { defineEventHandlers, queueTask } = require('../events')
const Decoders = require('@kmamal/media-decoders')
const { makeChannels } = require('../mixing')

const { loadSDL, listDevices } = require('../sdl')
const { RECORDING_RATE, copyConstraints, selectRecording } = require('./constraints')

const RECORDING_LATENCY = 0.02

class RecordingSource {
	constructor ({ device = null, channels = 1 } = {}) {
		this._device = device
		this._channels = channels
		this._tracks = new Set()
		this._feed = null
		this._writer = null
		this._stream = null
		this._buffer = Buffer.alloc(0)
		this._out = []
	}

	get feed () { return this._feed.buffer }

	_open () {
		const sdl = loadSDL()
		this._stream = sdl.audio.recording.openDevice(this._device, {
			channels: this._channels,
			frequency: RECORDING_RATE,
			format: 'f32',
			buffered: 512,
		})
		this._feed = Decoders.createAudioFeed()
		this._writer = Decoders.createAudioFeedWriter(this._feed, { sampleRate: RECORDING_RATE, latency: RECORDING_LATENCY })
		this._stream.on('readable', () => {
			try { this._read() }
			catch { this._lost() }
		})
		this._stream.on('close', () => { this._lost() })
		this._stream.play()
	}

	_read () {
		const stream = this._stream
		if (stream === null) { return }
		const available = stream.available
		if (available <= 0) { return }
		if (this._buffer.length < available) { this._buffer = Buffer.alloc(available) }
		const read = stream.getData(this._buffer, available)
		const channels = this._channels
		const frames = read / (channels * 4)
		if (frames === 0) { return }
		const data = new Float32Array(this._buffer.buffer, this._buffer.byteOffset, frames * channels)
		if (this._out.length === 0 || this._out[0].length < frames) { this._out = makeChannels(channels, frames) }
		const out = this._out.map((channel) => channel.subarray(0, frames))
		for (let i = 0; i < frames; i++) {
			for (let c = 0; c < channels; c++) { out[c][i] = data[i * channels + c] }
		}
		this._writer.write(out)
	}

	_close () {
		const stream = this._stream
		if (stream === null) { return }
		this._stream = null
		try { stream.close() }
		catch {}
		this._writer.end()
		this._writer = null
		this._feed.destroy()
	}

	_lost () {
		this._close()
		for (const track of this._tracks) { _endMediaStreamTrack(track) }
	}

	onTrackAdded (track) { this._tracks.add(track) }

	onTrackStopped (track) {
		this._tracks.delete(track)
		if (this._tracks.size === 0) { this._close() }
	}
}

const deviceId = (type, device) => device.id === null ? 'default' : `${type}:${device.id}`

const DEVICE_EVENTS = [ 'deviceAdd', 'deviceRemove' ]

class MediaDevices extends EventTarget {
	constructor () {
		super()
		this._listeners = new Set()
		this._watching = false
		this._pending = false
		this._onDevice = () => {
			if (this._pending) { return }
			this._pending = true
			queueTask(() => {
				this._pending = false
				this.dispatchEvent(new Event('devicechange'))
			})
		}
	}

	addEventListener (type, listener, options) {
		super.addEventListener(type, listener, options)
		if (type !== 'devicechange' || typeof listener !== 'function' && typeof listener?.handleEvent !== 'function') { return }
		this._listeners.add(listener)
		this._watch(true)
	}

	removeEventListener (type, listener, options) {
		super.removeEventListener(type, listener, options)
		if (type !== 'devicechange') { return }
		this._listeners.delete(listener)
		if (this._listeners.size === 0) { this._watch(false) }
	}

	_watch (wanted) {
		if (wanted === this._watching) { return }
		let sdl
		try { sdl = loadSDL() }
		catch { return }
		this._watching = wanted
		const method = wanted ? 'on' : 'off'
		for (const kind of [ 'playback', 'recording' ]) {
			for (const event of DEVICE_EVENTS) { sdl.audio[kind][method](event, this._onDevice) }
		}
	}

	enumerateDevices () {
		const list = []
		for (const device of listDevices('recording')) {
			list.push({ deviceId: deviceId('recording', device), kind: 'audioinput', label: device.name ?? 'Default', groupId: '' })
		}
		for (const device of listDevices('playback')) {
			list.push({ deviceId: deviceId('playback', device), kind: 'audiooutput', label: device.name ?? 'Default', groupId: '' })
		}
		return Promise.resolve(list)
	}

	getSupportedConstraints () {
		return { deviceId: true, channelCount: true, sampleRate: true }
	}

	getUserMedia (constraints = {}) {
		return new Promise((resolve) => { resolve(this._getUserMedia(constraints)) })
	}

	_getUserMedia (constraints) {
		if (constraints.video) { throw notSupportedError("video capture is not supported") }
		if (!constraints.audio) { throw new TypeError("getUserMedia() needs audio constraints") }

		const audio = typeof constraints.audio === 'object' ? constraints.audio : {}
		const sdl = loadSDL()
		if (!sdl.audio.isAvailable()) { throw notFoundError("the audio subsystem is not available") }

		const devices = [ { id: 'default', device: null } ]
		for (const device of listDevices('recording')) {
			if (device.id !== null) { devices.push({ id: deviceId('recording', device), device }) }
		}
		const { id, device, channels, sampleRate } = selectRecording(audio, devices)

		const source = new RecordingSource({ device, channels })
		try { source._open() }
		catch (error) {
			throw abortError(error.message)
		}
		const track = MediaStreamTrack._create({
			kind: 'audio',
			label: device?.name ?? 'Default',
			source,
			settings: { deviceId: id, channelCount: channels, sampleRate },
			constraints: copyConstraints(audio),
			feed: source.feed,
		})

		return new MediaStream([ track ])
	}
}

defineEventHandlers(MediaDevices.prototype, [ 'devicechange' ])

let mediaDevices = null
const getMediaDevices = () => {
	if (mediaDevices === null) { mediaDevices = new MediaDevices() }
	return mediaDevices
}

module.exports = {
	MediaDevices,
	getMediaDevices,
}

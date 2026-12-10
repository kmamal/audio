const { createAudioFeedPlayer } = require('@kmamal/media-elements')
const { resizeChannels } = require('../mixing')
const { remoteSide } = require('../remote/notify')

const MAX_CHANNELS = 8

class FeedSource {
	constructor (feed, context, options) {
		this._reader = createAudioFeedPlayer(feed, { ...options, sampleRate: context.sampleRate, reserved: remoteSide() })
		this._channels = []
		this._views = []
		this._blockId = -1
		this._out = null
	}

	get gain () { return this._reader.gain }

	ready (frames) { return this._reader.wait(frames) }

	render (context) {
		if (this._blockId === context._blockId && this._out !== null) { return this._out }
		this._blockId = context._blockId
		const channels = resizeChannels(this._channels, MAX_CHANNELS, context._quantum)
		this._channels = channels
		this._reader.readInto(channels, context._feedLatency())
		const count = Math.max(1, this._reader.channels)
		if (this._views.length !== count || this._views[0] !== channels[0]) { this._views = channels.slice(0, count) }
		this._out = this._views
		return this._out
	}

	close () { this._reader.close() }
}

module.exports = { FeedSource }

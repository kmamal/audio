const { mixAdd, resizeChannels } = require('../mixing')
const { FeedSource } = require('./feed-source')

class FeedMixer {
	constructor (context) {
		this._context = context
		this._sources = new Set()
		this._shared = new Map()
		this._players = new Map()
		this._mix = []
	}

	play (feed, id) {
		if (this._players.has(id)) { return }
		const source = new FeedSource(feed, this._context, { primary: true })
		this._players.set(id, source)
		this._sources.add(source)
	}

	stop (id) {
		const source = this._players.get(id)
		if (source === undefined) { return }
		this._players.delete(id)
		this._sources.delete(source)
		source.close()
	}

	share (feed, id) {
		if (this._shared.has(id)) { return this._shared.get(id) }
		const source = new FeedSource(feed, this._context, { applyVolume: false })
		this._sources.add(source)
		this._shared.set(id, source)
		return source
	}

	close () {
		for (const source of this._sources) { source.close() }
		this._sources.clear()
		this._shared.clear()
		this._players.clear()
	}

	mixInto (output) {
		if (this._players.size === 0) { return output }
		const context = this._context
		const mix = resizeChannels(this._mix, output.length, context._quantum)
		this._mix = mix
		for (let c = 0; c < output.length; c++) { mix[c].set(output[c]) }
		for (const source of this._players.values()) { mixAdd(mix, source.render(context), 'speakers') }
		return mix
	}
}

module.exports = { FeedMixer }

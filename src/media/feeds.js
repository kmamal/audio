const { _reserveAudioFeedPlayer } = require('@kmamal/media-elements')
const { invalidStateError, notFoundError } = require('../errors')

const holders = new WeakMap()
const streams = new FinalizationRegistry((stop) => { stop() })
const ids = new WeakMap()
let nextId = 1

// Feeds cross to the render worker as these ids, because each postMessage of a SharedArrayBuffer arrives as a new object, so the buffer itself cannot be a map key there.
const feedId = (feed) => {
	let id = ids.get(feed)
	if (id === undefined) {
		id = nextId++
		ids.set(feed, id)
	}
	return id
}

const elementSources = new WeakSet()

const reservations = new WeakMap()

const reserveShared = (context, feed, id) => {
	if (context._target === 'closed') { return }
	let reserved = reservations.get(context)
	if (reserved === undefined) {
		reserved = new Set()
		reservations.set(context, reserved)
	}
	if (reserved.has(id)) { return }
	reserved.add(id)
	_reserveAudioFeedPlayer(feed)
}

const outputs = new Map()

const outputFor = (sinkId) => {
	const key = JSON.stringify(sinkId)
	let context = outputs.get(key)
	if (context === undefined || context._target === 'closed') {
		const { AudioContext } = require('../context/audio-context')
		context = new AudioContext({ sinkId })
		outputs.set(key, context)
	}
	return context
}

const checkSinkId = (sinkId) => {
	const { normalizeSinkId, lookupDevice } = require('../context/audio-context')
	const normalized = normalizeSinkId(sinkId)
	if (typeof normalized === 'string' && lookupDevice(normalized) === undefined) {
		throw notFoundError(`no playback device matches ${normalized}`)
	}
	return normalized
}

const playDefault = (stream, sinkId) => {
	const [ track ] = stream.getAudioTracks()
	const { feed, control } = track
	if (holders.has(feed) || elementSources.has(feed)) { return }
	const target = outputFor(sinkId)
	const id = feedId(feed)
	target._playFeed({ feed, control }, id)
	const entry = { stop: null }
	entry.stop = () => {
		if (holders.get(feed) !== entry) { return }
		holders.delete(feed)
		target._stopFeed(id)
	}
	holders.set(feed, entry)
	streams.register(stream, entry.stop)
}

const moveDefault = (stream, sinkId) => {
	const [ track ] = stream.getAudioTracks()
	const entry = holders.get(track.feed)
	if (entry === undefined) { return }
	entry.stop()
	playDefault(stream, sinkId)
}

const checkFree = (feed) => {
	if (elementSources.has(feed)) { throw invalidStateError("the media element is already connected to a MediaElementAudioSourceNode") }
}

const takeFeed = (feed) => {
	checkFree(feed)
	elementSources.add(feed)
	holders.get(feed)?.stop()
}

module.exports = {
	feedId,
	outputFor,
	checkSinkId,
	playDefault,
	moveDefault,
	checkFree,
	takeFeed,
	reserveShared,
}

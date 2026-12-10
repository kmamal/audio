const { invalidStateError } = require('../errors')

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

const playMediaStream = (stream, context) => {
	const track = stream?.getAudioTracks?.().find((item) => item.feed instanceof SharedArrayBuffer)
	if (track === undefined) { throw new TypeError("stream must have an audio track with a feed") }
	if (context !== undefined) {
		const { AudioContext } = require('../context/audio-context')
		if (!(context instanceof AudioContext)) { throw new TypeError("context must be an AudioContext") }
	}
	const { feed, control } = track
	if (elementSources.has(feed)) { return () => {} }
	holders.get(feed)?.stop()
	let target = context
	if (target === undefined) {
		const { getDefaultContext } = require('../context/default')
		target = getDefaultContext()
	}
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
	return entry.stop
}

const playDefault = (stream) => {
	const [ track ] = stream.getAudioTracks()
	if (holders.has(track.feed)) { return }
	playMediaStream(stream)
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
	playMediaStream,
	playDefault,
	checkFree,
	takeFeed,
}

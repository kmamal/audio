const Elements = require('@kmamal/media-elements')
const { getFetch, getResolve } = require('../config')
const { playMediaStream, playDefault } = require('./feeds')

const configured = (options) => ({
	fetch: (...args) => getFetch()(...args),
	resolve: (location) => getResolve()(location),
	...options,
})

class Audio extends Elements.HTMLAudioElement {
	constructor (src, options = {}) {
		super(src, configured(options))
	}

	play () {
		playDefault(this.captureStream())
		return super.play()
	}
}

class Video extends Elements.HTMLVideoElement {
	constructor (options = {}) {
		super(configured(options))
	}

	play () {
		playDefault(this.captureStream())
		return super.play()
	}
}

module.exports = {
	HTMLMediaElement: Elements.HTMLMediaElement,
	HTMLAudioElement: Elements.HTMLAudioElement,
	HTMLVideoElement: Elements.HTMLVideoElement,
	MediaError: Elements.MediaError,
	Audio,
	Video,
	playMediaStream,
}

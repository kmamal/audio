const Elements = require('@kmamal/media-elements')
const { playMediaStream, playDefault } = require('./feeds')

class Audio extends Elements.HTMLAudioElement {
	constructor (src, options = {}) {
		super(src, options)
	}

	play () {
		playDefault(this.captureStream())
		return super.play()
	}
}

class Video extends Elements.HTMLVideoElement {
	constructor (options = {}) {
		super(options)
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

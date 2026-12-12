const Elements = require('@kmamal/media-elements')
const { playDefault, moveDefault, checkSinkId } = require('./feeds')
const { queueTask } = require('../events')

const withSink = (Base) => class extends Base {
	get sinkId () { return this._sinkId ?? '' }

	setSinkId (sinkId) {
		let normalized
		try { normalized = checkSinkId(sinkId) }
		catch (error) { return Promise.reject(error) }
		return new Promise((resolve) => {
			queueTask(() => {
				this._sinkId = normalized
				if (this._playsDefault) { moveDefault(this.captureStream(), normalized) }
				resolve()
			})
		})
	}

	play () {
		this._playsDefault = true
		playDefault(this.captureStream(), this.sinkId)
		return super.play()
	}
}

class Audio extends withSink(Elements.HTMLAudioElement) {
	constructor (src, options = {}) {
		super(src, options)
	}
}

class Video extends withSink(Elements.HTMLVideoElement) {
	constructor (options = {}) {
		super(options)
	}
}

module.exports = {
	HTMLMediaElement: Elements.HTMLMediaElement,
	HTMLAudioElement: Elements.HTMLAudioElement,
	HTMLVideoElement: Elements.HTMLVideoElement,
	MediaError: Elements.MediaError,
	Audio,
	Video,
}

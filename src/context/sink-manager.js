const { SDLSink, findDevice } = require('../sink/sdl')
const { NullSink } = require('../sink/null')
const { CaptureSink } = require('../sink/capture')

class SinkManager {
	constructor (host, { sinkId, buffered, capture, device }) {
		this._host = host
		this._buffered = buffered
		this._capture = capture
		this._sinkId = sinkId
		this._hasDevice = true
		this._device = device
		this.sink = null
	}

	get kind () { return this.sink?.kind ?? 'null' }

	get outputLatency () {
		const { sink } = this
		if (sink === null) { return 0 }
		const queued = Number.isFinite(sink.queuedFrames) ? sink.queuedFrames : 0
		return (queued + sink.bufferedFrames) / this._host.sampleRate
	}

	_fallBack (error) {
		this._sinkId = ''
		this._hasDevice = false
		this._host.onFallBack(error)
	}

	open () {
		const host = this._host
		const options = { sampleRate: host.sampleRate, channels: host.channels(), buffered: this._buffered }

		if (this._capture !== null) {
			this.sink = new CaptureSink({
				capture: this._capture,
				onFull: (id) => { host.onCapture('captured', id) },
				onSuspend: (frame) => { host.onCapture('captureSuspended', frame) },
			})
		}
		else if (typeof this._sinkId === 'object') {
			this.sink = new NullSink(options)
		}
		else {
			try {
				const device = this._hasDevice ? this._device : findDevice(this._sinkId)
				this.sink = new SDLSink({
					...options,
					sinkId: this._sinkId,
					device,
					onClose: () => { this._lost() },
					onDrain: () => { host.driver.onDrain() },
				})
			}
			catch {
				this.sink = new NullSink(options)
				if (this._sinkId !== '') { this._fallBack(`no playback device matches ${this._sinkId}`) }
			}
		}

		host.driver.attach(this.sink)
		host.onReport()
	}

	_lost () {
		const host = this._host
		if (host.target() === 'closed') { return }
		const previous = this.sink
		this.sink = null
		host.driver.detach()
		queueMicrotask(() => {
			if (host.target() === 'closed' || this.sink !== null) { return }
			this.open()
			if (this.sink.kind === 'null' && previous.kind === 'sdl') {
				this._fallBack(null)
				host.onReport()
			}
			if (host.target() === 'running') { this.sink.play() }
		})
	}

	reopen () {
		if (this.sink === null) { return }
		const running = this._host.target() === 'running'
		this.sink.close()
		this.open()
		if (running) { this.sink.play() }
	}

	use (sinkId, device) {
		const running = this._host.target() === 'running'
		this.sink?.close()
		this._sinkId = sinkId
		this._hasDevice = true
		this._device = device
		this.open()
		if (running) { this.sink.play() }
	}

	close () {
		this.sink?.close()
		this.sink = null
	}
}

module.exports = { SinkManager }

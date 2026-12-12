const { CLOCK } = require('./clock')
const Timers = require('node:timers')

const PUMP_INTERVAL = 5
const FALLBACK_INTERVAL = 50

class RenderDriver {
	constructor ({ quantum, sampleRate, clock, render, outputLatency }, { buffered, lead, adaptive }) {
		this._quantum = quantum
		this._sampleRate = sampleRate
		this._clock = clock
		this._render = render
		this._outputLatency = outputLatency
		this._buffered = buffered
		this._leadMax = Math.max(this._blocks(lead * sampleRate), 2 * buffered)
		this._adaptive = adaptive
		this._leadMin = this._leadMax
		this._leadFrames = this._leadMax
		this._underruns = 0
		this._primed = false
		this._sink = null
		this._timer = null
		this._lastPump = 0
	}

	_blocks (frames) { return Math.ceil(frames / this._quantum) * this._quantum }

	_interval () { return this._sink?.drivesPump ? FALLBACK_INTERVAL : PUMP_INTERVAL }

	attach (sink) {
		this._sink = sink
		const margin = sink.drivesPump ? 2 * this._quantum : this._blocks(2 * PUMP_INTERVAL / 1000 * this._sampleRate)
		this._leadMin = this._adaptive ? Math.min(this._buffered + margin, this._leadMax) : this._leadMax
		this._leadFrames = this._leadMin
		this._underruns = sink.underruns ?? 0
		this._primed = false
		if (this._timer !== null) { this._startTimer() }
	}

	detach () { this._sink = null }

	_startTimer () {
		if (this._timer !== null) { Timers.clearInterval(this._timer) }
		this._timer = Timers.setInterval(() => { this.pump() }, this._interval())
		this._timer.unref()
	}

	start () {
		if (this._timer !== null) { return }
		this._startTimer()
		setImmediate(() => {
			if (this._timer === null) { return }
			this.pump()
			this._sink?.play()
		})
	}

	stop () {
		if (this._timer === null) { return }
		Timers.clearInterval(this._timer)
		this._timer = null
		this._sink?.pause()
	}

	onDrain () {
		if (this._timer !== null) { this.pump() }
	}

	pump () {
		const sink = this._sink
		if (sink === null) { return }
		const clock = this._clock
		const quantum = this._quantum

		const underruns = sink.underruns
		const starved = underruns === undefined ? sink.queuedFrames <= 0 : underruns !== this._underruns
		if (underruns !== undefined) {
			if (starved) { clock[CLOCK.UNDERRUNS] += (underruns - this._underruns) >>> 0 }
			this._underruns = underruns
		}
		else if (this._primed && starved) { clock[CLOCK.UNDERRUNS]++ }
		if (this._primed && starved && this._leadFrames < this._leadMax) {
			this._leadFrames = Math.min(this._blocks(this._leadFrames * 2), this._leadMax)
		}

		const lead = this._leadFrames
		const limit = Math.ceil(lead / quantum) + 1
		let rendered = 0
		const blockSeconds = quantum / this._sampleRate
		while (sink.queuedFrames < lead && rendered++ < limit) {
			const start = performance.now()
			sink.writeBlock(this._render(), quantum)
			const busy = (performance.now() - start) / 1000
			clock[CLOCK.BUSY] += busy
			clock[CLOCK.RENDERED] += quantum
			if (busy / blockSeconds > clock[CLOCK.PEAK]) { clock[CLOCK.PEAK] = busy / blockSeconds }
		}
		if (sink.queuedFrames >= lead) { this._primed = true }

		clock[CLOCK.LEAD] = this._leadFrames
		clock[CLOCK.OUTPUT_LATENCY] = this._outputLatency()
		this._lastPump = performance.now()
	}
}

module.exports = { RenderDriver }

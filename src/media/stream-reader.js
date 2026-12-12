const { HALF_TAPS, TAPS, PHASES, getKernel } = require('../dsp/resample')
const { makeChannels, mixAdd, resizeChannels, zeroChannels } = require('../mixing')

const TARGET_SECONDS = 0.04
const SMOOTHING = 0.02
const GAIN = 0.01
const MAX_CORRECTION = 0.002

const nextPowerOfTwo = (x) => 2 ** Math.ceil(Math.log2(Math.max(x, 1)))

class StreamReader {
	constructor (producer, consumer) {
		this._nominal = producer.sampleRate / consumer.sampleRate
		this._kernel = getKernel(Math.min(1, consumer.sampleRate / producer.sampleRate))
		this._weights = new Float32Array(TAPS)
		this._target = Math.ceil(TARGET_SECONDS * producer.sampleRate) + producer._quantum + Math.ceil(consumer._quantum * this._nominal) + TAPS
		this._capacity = nextPowerOfTwo(4 * this._target + producer._quantum)
		this._mask = this._capacity - 1
		this._ring = []
		this._write = 0
		this._position = 0
		this._fill = 0
		this._primed = false
		this._reads = 0
		this._blockId = -1
		this._out = []
	}

	_remix (count) {
		const ring = makeChannels(count, this._capacity)
		if (this._ring.length > 0) { mixAdd(ring, this._ring, 'speakers') }
		this._ring = ring
	}

	write (channels) {
		const n = channels[0].length
		if (this._write + n - Math.floor(this._position) + HALF_TAPS > this._capacity) {
			if (this._reads === 0) { return false }
			this._reads = 0
			this._position = this._write + n - this._target
			this._fill = this._target
		}
		if (channels.length !== this._ring.length) { this._remix(channels.length) }
		const start = this._write & this._mask
		const first = Math.min(n, this._capacity - start)
		for (let c = 0; c < channels.length; c++) {
			const source = channels[c]
			const ring = this._ring[c]
			ring.set(first === n ? source : source.subarray(0, first), start)
			if (first < n) { ring.set(source.subarray(first), 0) }
		}
		this._write += n
		return true
	}

	read (context) {
		if (this._blockId === context._blockId) { return this._out }
		this._blockId = context._blockId
		this._reads++
		const N = context._quantum
		const ring = this._ring
		const out = resizeChannels(this._out, Math.max(1, ring.length), N)
		this._out = out

		const fill = this._write - this._position
		if (!this._primed) {
			if (fill < this._target) {
				zeroChannels(out)
				return out
			}
			this._primed = true
			this._fill = fill
		}
		this._fill += (fill - this._fill) * SMOOTHING
		const correction = Math.min(Math.max((this._fill - this._target) / this._target * GAIN, -MAX_CORRECTION), MAX_CORRECTION)
		const step = this._nominal * (1 + correction)
		if (Math.floor(this._position + (N - 1) * step) + HALF_TAPS >= this._write) {
			this._primed = false
			zeroChannels(out)
			return out
		}

		const kernel = this._kernel
		const weights = this._weights
		const mask = this._mask
		const position = this._position
		for (let i = 0; i < N; i++) {
			const at = position + i * step
			const i0 = Math.floor(at)
			const phase = (at - i0) * PHASES
			const p0 = Math.floor(phase)
			const pf = phase - p0
			const base0 = p0 * TAPS
			const base1 = base0 + TAPS
			for (let k = 0; k < TAPS; k++) { weights[k] = kernel[base0 + k] + (kernel[base1 + k] - kernel[base0 + k]) * pf }
			const first = i0 - HALF_TAPS + 1
			for (let c = 0; c < ring.length; c++) {
				const source = ring[c]
				let sum = 0
				for (let k = 0; k < TAPS; k++) { sum += source[(first + k) & mask] * weights[k] }
				out[c][i] = sum
			}
		}
		this._position = position + N * step
		return out
	}
}

module.exports = { StreamReader }

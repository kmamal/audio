import { next } from './module-counter.mjs'

const count = next()

globalThis.registerProcessor('module-processor', class extends globalThis.AudioWorkletProcessor {
	process (inputs, outputs) {
		outputs[0][0].fill(count)
		return true
	}
})

globalThis.port.onmessage = () => { globalThis.port.postMessage({ count, sampleRate: globalThis.sampleRate }) }

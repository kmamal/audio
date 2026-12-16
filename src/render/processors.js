const { MediaStream, MediaStreamTrack } = require('@kmamal/media-elements')

const MODULES = [
	'../audio-param',
	'../audio-node',
	'../audio-listener',
	'../audio-buffer',
	'../periodic-wave',
	'../context/base',
	'../context/audio-context',
	'../context/offline-audio-context',
	'../nodes/destination',
	'../nodes/gain',
	'../nodes/constant-source',
	'../nodes/delay',
	'../nodes/buffer-source',
	'../nodes/oscillator',
	'../nodes/biquad-filter',
	'../nodes/iir-filter',
	'../nodes/wave-shaper',
	'../nodes/dynamics-compressor',
	'../nodes/convolver',
	'../nodes/channel-splitter',
	'../nodes/channel-merger',
	'../nodes/stereo-panner',
	'../nodes/panner',
	'../nodes/analyser',
	'../nodes/script-processor',
	'../nodes/audio-worklet-node',
	'../nodes/media-nodes',
]

const PROCESSOR_NAME = /(?:Processor|Renderer|Data)$/u

const collect = () => {
	const out = {}
	for (const path of MODULES) {
		for (const [ name, value ] of Object.entries(require(path))) {
			if (typeof value === 'function' && PROCESSOR_NAME.test(name)) { out[name] = value }
		}
	}
	return out
}

let processors = null

const FACTORIES = {
	MediaStream: ({ tracks }) => new MediaStream(tracks.filter((track) => track !== null)),
	MediaStreamTrack: ({ init, state }) => {
		const track = MediaStreamTrack._create({ ...init, enabled: state.enabled, readyState: state.readyState })
		track._feedId = state.feedId
		return track
	},
}

const construct = (cls, init) => {
	const factory = FACTORIES[cls]
	if (factory !== undefined) { return factory(init) }
	processors ??= collect()
	const Class = processors[cls]
	if (Class === undefined) { throw new Error(`unknown processor '${cls}'`) }
	return new Class(init)
}

module.exports = { construct }

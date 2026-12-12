const { MAX_CHANNELS } = require('../constants')
const { AudioNode, NodeProcessor } = require('../audio-node')
const { indexSizeError, invalidStateError } = require('../errors')
const { toUnsignedLong } = require('../validate')
const { applyChannelOptions, checkOptions } = require('./options')

class ChannelMergerNode extends AudioNode {
	constructor (context, rawOptions) {
		const options = checkOptions(rawOptions, 'ChannelMergerNode')
		const numberOfInputs = options.numberOfInputs === undefined ? 6 : toUnsignedLong(options.numberOfInputs)
		if (numberOfInputs < 1 || numberOfInputs > MAX_CHANNELS) {
			throw indexSizeError(`numberOfInputs must be between 1 and ${MAX_CHANNELS}`)
		}
		super(context, {
			numberOfInputs,
			numberOfOutputs: 1,
			channelCount: 1,
			channelCountMode: 'explicit',
			channelInterpretation: 'speakers',
		})
		applyChannelOptions(this, options)
		this._create('ChannelMergerProcessor')
	}

	_setChannelCount (count) {
		if (count !== 1) { throw invalidStateError("ChannelMergerNode channelCount can not be changed") }
	}

	_setChannelCountMode (mode) {
		if (mode !== 'explicit') { throw invalidStateError("ChannelMergerNode channelCountMode can not be changed") }
	}
}

class ChannelMergerProcessor extends NodeProcessor {
	_process (inputs) {
		const out = this._setOutputChannels(0, this._numberOfInputs)
		for (let i = 0; i < this._numberOfInputs; i++) { out[i].set(inputs[i][0]) }
	}
}

module.exports = {
	ChannelMergerNode,
	ChannelMergerProcessor,
}

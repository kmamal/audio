const { AudioParam, defineParamAccessors } = require('./audio-param')
const { checkFloat } = require('./validate')
const { Processor } = require('./render/processor')

const NAMES = [ 'positionX', 'positionY', 'positionZ', 'forwardX', 'forwardY', 'forwardZ', 'upX', 'upY', 'upZ' ]
const DEFAULTS = [ 0, 0, 0, 0, 0, -1, 0, 1, 0 ]

class AudioListener {
	constructor (context) {
		this._context = context
		const params = {}
		for (let k = 0; k < NAMES.length; k++) {
			const name = NAMES[k]
			params[name] = new AudioParam(context, { name: `AudioListener.${name}`, defaultValue: DEFAULTS[k] })
			this[`_${name}`] = params[name]
		}
		context._remote.create(this, 'ListenerProcessor', { context, params })
	}

	_params () { return NAMES.map((name) => this[`_${name}`]) }

	setPosition (x, y, z) {
		const values = [ checkFloat(x, 'x'), checkFloat(y, 'y'), checkFloat(z, 'z') ]
		this.positionX.value = values[0]
		this.positionY.value = values[1]
		this.positionZ.value = values[2]
	}

	setOrientation (x, y, z, xUp, yUp, zUp) {
		const values = [ checkFloat(x, 'x'), checkFloat(y, 'y'), checkFloat(z, 'z'), checkFloat(xUp, 'xUp'), checkFloat(yUp, 'yUp'), checkFloat(zUp, 'zUp') ]
		this.forwardX.value = values[0]
		this.forwardY.value = values[1]
		this.forwardZ.value = values[2]
		this.upX.value = values[3]
		this.upY.value = values[4]
		this.upZ.value = values[5]
	}
}

defineParamAccessors(AudioListener, NAMES)

class ListenerProcessor extends Processor {
	constructor ({ context, params }) {
		super()
		this._context = context
		for (const name of NAMES) { this[`_${name}`] = params[name] }
		this._blockId = -1
		this._blocks = { values: new Array(9), constant: true }
		context._listener = this
	}

	_params () { return NAMES.map((name) => this[`_${name}`]) }

	_block () {
		const context = this._context
		const blocks = this._blocks
		if (this._blockId === context._blockId) { return blocks }
		this._blockId = context._blockId
		const params = this._params()
		let constant = true
		for (let k = 0; k < 9; k++) {
			blocks.values[k] = params[k]._block()
			if (!params[k]._isConstant()) { constant = false }
		}
		blocks.constant = constant
		return blocks
	}
}

defineParamAccessors(ListenerProcessor, NAMES)

module.exports = {
	AudioListener,
	ListenerProcessor,
}

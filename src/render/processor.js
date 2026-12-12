class Transfer {
	constructor (value, list) {
		this.value = value
		this.list = list
	}
}

const emit = (object, type, data, transfer, urgent = false) => {
	object._host?.emit(object._rid, type, data, transfer, urgent)
}

class Processor {
	_emit (type, data, transfer, urgent = false) { emit(this, type, data, transfer, urgent) }
}

module.exports = {
	Processor,
	Transfer,
	emit,
}

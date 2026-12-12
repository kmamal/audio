
const make = (name) => (message) => new DOMException(message, name)

class OverconstrainedError extends DOMException {
	constructor (constraint, message = '') {
		super(message, 'OverconstrainedError')
		this._constraint = String(constraint)
	}

	get constraint () { return this._constraint }
}

module.exports = {
	indexSizeError: make('IndexSizeError'),
	invalidStateError: make('InvalidStateError'),
	notSupportedError: make('NotSupportedError'),
	invalidAccessError: make('InvalidAccessError'),
	encodingError: make('EncodingError'),
	notAllowedError: make('NotAllowedError'),
	notFoundError: make('NotFoundError'),
	syntaxError: make('SyntaxError'),
	abortError: make('AbortError'),
	dataCloneError: make('DataCloneError'),
	overconstrainedError: (constraint, message) => new OverconstrainedError(constraint, message),
}

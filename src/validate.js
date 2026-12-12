const { MOST_POSITIVE_FLOAT } = require('./constants')

const checkFinite = (value, what) => {
	const number = Number(value)
	if (!Number.isFinite(number)) { throw new TypeError(`${what} must be a finite number`) }
	return number
}

const toUnsignedLong = (value) => {
	const number = Number(value)
	if (!Number.isFinite(number)) { return 0 }
	const truncated = Math.trunc(number)
	return ((truncated % 2 ** 32) + 2 ** 32) % 2 ** 32
}

const checkFloat = (value, what) => {
	const number = Number(value)
	if (!Number.isFinite(number) || Math.abs(number) > MOST_POSITIVE_FLOAT) { throw new TypeError(`${what} must be a finite float`) }
	return Math.fround(number)
}

const isEnum = (value, allowed) => allowed.includes(value)

const checkEnum = (value, allowed, what) => {
	if (!allowed.includes(value)) { throw new TypeError(`${what} must be one of ${allowed.map((x) => `'${x}'`).join(', ')}`) }
	return value
}

module.exports = {
	checkFinite,
	checkFloat,
	checkEnum,
	isEnum,
	toUnsignedLong,
}

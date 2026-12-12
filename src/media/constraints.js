const { overconstrainedError } = require('../errors')
const { isDefaultId } = require('../sdl')

const RECORDING_RATE = 48000
const MAX_CHANNELS = 8

const KEYS = [ 'deviceId', 'channelCount', 'sampleRate' ]
const BOUNDS = [ 'exact', 'ideal', 'min', 'max' ]

const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value)

const copyValue = (value) => {
	if (Array.isArray(value)) { return value.slice() }
	if (!isObject(value)) { return value }
	const copy = {}
	for (const key of BOUNDS) {
		if (value[key] !== undefined) { copy[key] = copyValue(value[key]) }
	}
	return copy
}

const copySet = (set) => {
	const copy = {}
	for (const key of KEYS) {
		if (set[key] !== undefined) { copy[key] = copyValue(set[key]) }
	}
	return copy
}

const copyConstraints = (constraints) => {
	const copy = copySet(constraints)
	if (Array.isArray(constraints.advanced)) { copy.advanced = constraints.advanced.filter(isObject).map(copySet) }
	return copy
}

const normalize = (value, bare) => {
	if (value === undefined) { return {} }
	if (isObject(value)) { return value }
	return { [bare]: value }
}

const toId = (value) => isDefaultId(value) ? 'default' : String(value)

const matchesId = (wanted, id) => (Array.isArray(wanted) ? wanted : [ wanted ]).some((value) => toId(value) === id)

const intersect = (range, { exact, min, max }) => {
	let [ low, high ] = range
	if (exact !== undefined) {
		low = Math.max(low, Number(exact))
		high = Math.min(high, Number(exact))
	}
	if (min !== undefined) { low = Math.max(low, Number(min)) }
	if (max !== undefined) { high = Math.min(high, Number(max)) }
	return low <= high ? [ low, high ] : null
}

const narrow = (candidate, set, bare) => {
	const deviceId = normalize(set.deviceId, bare)
	if (deviceId.exact !== undefined && !matchesId(deviceId.exact, candidate.id)) { return null }

	const range = intersect(candidate.channels, normalize(set.channelCount, bare))
	if (range === null) { return null }
	const channels = [ Math.ceil(range[0]), Math.floor(range[1]) ]
	if (channels[0] > channels[1]) { return null }

	if (intersect([ RECORDING_RATE, RECORDING_RATE ], normalize(set.sampleRate, bare)) === null) { return null }

	return { ...candidate, channels }
}

const selectRecording = (constraints, devices) => {
	const candidates = devices.map(({ id, device }) => ({ id, device, channels: [ 1, MAX_CHANNELS ] }))

	let remaining = candidates.map((candidate) => narrow(candidate, constraints, 'ideal')).filter(Boolean)
	if (remaining.length === 0) {
		const failed = KEYS.find((key) => !candidates.some((candidate) => narrow(candidate, { [key]: constraints[key] }, 'ideal'))) ?? ''
		throw overconstrainedError(failed, `no recording device satisfies the ${failed} constraint`)
	}

	const advanced = Array.isArray(constraints.advanced) ? constraints.advanced.filter(isObject) : []
	for (const set of advanced) {
		const narrowed = remaining.map((candidate) => narrow(candidate, set, 'exact')).filter(Boolean)
		if (narrowed.length > 0) { remaining = narrowed }
	}

	const deviceId = normalize(constraints.deviceId, 'ideal')
	const chosen = (deviceId.ideal !== undefined && remaining.find((candidate) => matchesId(deviceId.ideal, candidate.id))) || remaining[0]

	const ideal = Math.round(Number(normalize(constraints.channelCount, 'ideal').ideal ?? 1))
	const [ low, high ] = chosen.channels
	const channels = Math.min(Math.max(Number.isFinite(ideal) ? ideal : low, low), high)

	return { id: chosen.id, device: chosen.device, channels, sampleRate: RECORDING_RATE }
}

module.exports = {
	RECORDING_RATE,
	copyConstraints,
	selectRecording,
}

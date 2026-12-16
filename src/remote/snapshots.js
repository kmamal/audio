const { MediaStream, MediaStreamTrack, _endMediaStreamTrack } = require('@kmamal/media-elements')
const { feedId } = require('../media/feeds')

const HOOKS = [
	[
		MediaStreamTrack,
		{
			snapshot: (track) => ({
				cls: 'MediaStreamTrack',
				init: {
					init: {
						kind: track.kind,
						label: track.label,
						source: track._source,
						settings: track._settings,
						feed: track.feed,
						control: track.control,
						id: track.id,
					},
					state: { enabled: track.enabled, readyState: track.readyState, feedId: track.feed === null ? null : feedId(track.feed) },
				},
			}),
			onRemote: (track, type) => {
				if (type === 'ended') { _endMediaStreamTrack(track) }
			},
			methods: [ 'stop' ],
			setters: [ 'enabled' ],
		},
	],
	[
		MediaStream,
		{
			snapshot: (stream) => ({ cls: 'MediaStream', init: { tracks: stream.getTracks() } }),
			methods: [ 'addTrack', 'removeTrack' ],
		},
	],
]

let depth = 0

const forward = (object) => depth === 0 && object._ridOwner !== undefined && !object._ridOwner._failed

const forwardMethod = (proto, name) => {
	const original = proto[name]
	Object.defineProperty(proto, name, {
		...Object.getOwnPropertyDescriptor(proto, name),
		value: {
			[name] (...args) {
				if (!forward(this)) { return original.apply(this, args) }
				depth++
				let result
				try { result = original.apply(this, args) }
				finally { depth-- }
				this._ridOwner.send(this, name, args)
				return result
			},
		}[name],
	})
}

const forwardSetter = (proto, name) => {
	const descriptor = Object.getOwnPropertyDescriptor(proto, name)
	const { get, set } = descriptor
	Object.defineProperty(proto, name, {
		...descriptor,
		get,
		set (value) {
			if (!forward(this)) {
				set.call(this, value)
				return
			}
			depth++
			try { set.call(this, value) }
			finally { depth-- }
			this._ridOwner.assign(this, name, value)
		},
	})
}

for (const [ Class, { methods = [], setters = [] } ] of HOOKS) {
	for (const name of methods) { forwardMethod(Class.prototype, name) }
	for (const name of setters) { forwardSetter(Class.prototype, name) }
}

const hookFor = (object) => HOOKS.find(([ Class ]) => object instanceof Class)?.[1] ?? null

const snapshot = (object) => {
	if (object._snapshot !== undefined) { return object._snapshot() }
	return hookFor(object)?.snapshot(object) ?? null
}

const hasSnapshot = (object) => object._snapshot !== undefined || hookFor(object) !== null

const onRemote = (object, type, data) => {
	if (object._onEvent !== undefined) {
		object._onEvent(type, data)
		return
	}
	hookFor(object)?.onRemote?.(object, type, data)
}

module.exports = {
	snapshot,
	hasSnapshot,
	onRemote,
}

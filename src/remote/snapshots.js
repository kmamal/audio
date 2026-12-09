const { MediaStream, MediaStreamTrack } = require('@kmamal/media-elements')
const { feedId } = require('../media/feeds')

const HOOKS = [
	[
		MediaStreamTrack,
		{
			snapshot: (track) => ({
				cls: 'MediaStreamTrack',
				args: [
					{
						kind: track.kind,
						label: track.label,
						source: track._source,
						settings: track._settings,
						feed: track.feed,
						control: track.control,
						id: track.id,
					},
					{ enabled: track.enabled, readyState: track.readyState, feedId: track.feed === null ? null : feedId(track.feed) },
				],
			}),
			onRemote: (track, type) => {
				if (type === 'ended') { track._end() }
			},
		},
	],
	[
		MediaStream,
		{
			snapshot: (stream) => ({ cls: 'MediaStream', args: [ stream.getTracks() ] }),
		},
	],
]

const hookFor = (object) => HOOKS.find(([ Class ]) => object instanceof Class)?.[1] ?? null

const snapshot = (object) => {
	if (typeof object._snapshot === 'function') { return object._snapshot() }
	return hookFor(object)?.snapshot(object) ?? null
}

const hasSnapshot = (object) => typeof object._snapshot === 'function' || hookFor(object) !== null

const onRemote = (object, type, data) => {
	if (typeof object._onRemote === 'function') {
		object._onRemote(type, data)
		return
	}
	hookFor(object)?.onRemote?.(object, type, data)
}

module.exports = {
	snapshot,
	hasSnapshot,
	onRemote,
}

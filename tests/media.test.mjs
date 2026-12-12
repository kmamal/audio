import T from '@kmamal/testing'
import Path from 'node:path'
import V8 from 'node:v8'
import Vm from 'node:vm'
import M from '@kmamal/media-decoders'
import { audio, require, assets, assert, near, rms, dominantFrequency, throwsName, rejectsName, sleep, RATE } from './helpers.mjs'

const silentContext = () => new audio.AudioContext({ sinkId: { type: 'none' }, sampleRate: RATE })

const { outputFor } = require('../src/media/feeds.js')
const { selectRecording, copyConstraints } = require('../src/media/constraints.js')

const silentOutput = () => outputFor({ type: 'none' })

const listen = (context, node) => {
	const analyser = context.createAnalyser()
	analyser.fftSize = 16384
	node.connect(analyser)
	analyser.connect(context.destination)
	return () => {
		const data = new Float32Array(analyser.fftSize)
		analyser.getFloatTimeDomainData(data)
		return data
	}
}

T.test("audio::media::the element waits for the render thread to start", async (t) => {
	t.timeout(20e3)
	const context = silentContext()
	const element = new audio.Audio(Path.join(assets, 'tone.wav'))
	context.createMediaElementSource(element).connect(context.destination)
	const running = new Promise((resolve) => { context.addEventListener('statechange', resolve, { once: true }) })
	await element.play()
	await running
	assert.equal(context.state, 'running')
	assert.ok(element.currentTime < 0.03, `currentTime ${element.currentTime}`)
	element.pause()
	await context.close()
})

T.test("audio::media::closing the context while it starts releases the element", async (t) => {
	t.timeout(20e3)
	const context = silentContext()
	const element = new audio.Audio(Path.join(assets, 'tone.wav'))
	context.createMediaElementSource(element).connect(context.destination)
	await element.play()
	await context.close()
	const ended = new Promise((resolve) => { element.addEventListener('ended', resolve, { once: true }) })
	await Promise.race([ ended, sleep(3000) ])
	assert.equal(element.ended, true)
})

T.test("audio::media::audio element", async (t) => {
	t.timeout(20e3)
	const context = silentOutput()

	const element = new audio.Audio(Path.join(assets, 'tone.wav'))
	assert.equal(element.paused, true)
	assert.equal(Number.isNaN(element.duration), true)
	const events = []
	for (const type of [ 'loadstart', 'loadedmetadata', 'canplaythrough', 'play', 'playing', 'pause', 'ended', 'timeupdate' ]) {
		element.addEventListener(type, () => { events.push(type) })
	}

	await element.setSinkId({ type: 'none' })
	await element.play()
	near(element.duration, 1, 1e-3, 'duration')
	assert.equal(element.paused, false)
	assert.equal(context._feedIds.size, 1, 'plays through the default context when not captured')

	await sleep(300)
	assert.ok(element.currentTime > 0.1, `currentTime advanced to ${element.currentTime}`)
	element.pause()
	assert.equal(element.paused, true)
	const paused = element.currentTime
	await sleep(50)
	assert.equal(element.currentTime, paused)
	assert.equal(element.played.length, 1)
	assert.equal(element.played.start(0), 0)
	near(element.played.end(0), paused, 1e-6, 'played covers the first run')

	element.currentTime = 0.95
	element.playbackRate = 2
	const ended = new Promise((resolve) => { element.addEventListener('ended', resolve, { once: true }) })
	await element.play()
	await ended
	assert.equal(element.ended, true)
	assert.equal(element.currentTime, 1)
	assert.equal(context._feedIds.size, 1, 'the default output outlives the playback')
	assert.equal(element.paused, true)
	assert.ok(events.includes('ended') && events.includes('loadstart') && events.includes('canplaythrough'))
	assert.equal(element.played.length, 2)
	near(element.played.start(1), 0.95, 1e-3, 'played records the seek')
	near(element.played.end(1), 1, 1e-3, 'played runs to the end')
	throwsName(() => element.played.start(2), 'IndexSizeError')

	throwsName(() => { element.volume = 2 }, 'IndexSizeError')
	throwsName(() => { element.playbackRate = -1 }, 'NotSupportedError')
	throwsName(() => { element.defaultPlaybackRate = -1 }, 'NotSupportedError')
	assert.equal(element.canPlayType('audio/mpeg'), 'maybe')
	assert.equal(element.canPlayType('audio/ogg; codecs="vorbis"'), 'probably')
	assert.equal(element.canPlayType('video/mp4'), 'maybe')

	const missing = new audio.Audio(Path.join(assets, 'missing.wav'))
	await missing.setSinkId({ type: 'none' })
	await rejectsName(missing.play(), 'NotSupportedError')
	assert.equal(missing.error.code, audio.MediaError.MEDIA_ERR_SRC_NOT_SUPPORTED)

	await context.close()
})

T.test("audio::media::media element source node", async (t) => {
	t.timeout(20e3)
	const context = silentContext()
	const element = new audio.Audio(Path.join(assets, 'tone.mp3'))
	element.loop = true
	const node = context.createMediaElementSource(element)
	assert.equal(node.mediaElement, element)
	throwsName(() => context.createMediaElementSource(element), 'InvalidStateError')
	const read = listen(context, node)
	await element.play()
	await sleep(600)
	const data = read()
	assert.ok(rms(data) > 0.03, `rms ${rms(data)}`)
	near(dominantFrequency(data, RATE), 440, 8, 'element audio resampled on the fly')
	element.pause()
	await context.close()
})

T.test("audio::media::an element on a closed context keeps time by itself", async (t) => {
	t.timeout(20e3)
	const context = silentContext()
	await context.close()
	const element = new audio.Audio(Path.join(assets, 'tone.wav'))
	const read = listen(context, context.createMediaElementSource(element))
	await element.play()
	await sleep(300)
	assert.ok(element.currentTime > 0.2, `currentTime ${element.currentTime}`)
	assert.equal(read().every((x) => x === 0), true)
	element.pause()
})

T.test("audio::media::offline contexts have no media nodes", () => {
	const context = new audio.OfflineAudioContext(1, 128, RATE)
	const element = new audio.Audio(Path.join(assets, 'tone.wav'))
	for (const name of [ 'createMediaElementSource', 'createMediaStreamSource', 'createMediaStreamTrackSource', 'createMediaStreamDestination' ]) {
		assert.equal(context[name], undefined, name)
	}
	assert.throws(() => new audio.MediaElementAudioSourceNode(context, { mediaElement: element }), TypeError)
	assert.throws(() => new audio.MediaStreamAudioSourceNode(context, { mediaStream: element.captureStream() }), TypeError)
	assert.throws(() => new audio.MediaStreamTrackAudioSourceNode(context, { mediaStreamTrack: element.captureStream().getAudioTracks()[0] }), TypeError)
	assert.throws(() => new audio.MediaStreamAudioDestinationNode(context), TypeError)
})

T.test("audio::media::element source takes the feed from the default output", async (t) => {
	t.timeout(20e3)
	const context = silentOutput()
	const element = new audio.Audio(Path.join(assets, 'tone.wav'))
	await element.setSinkId({ type: 'none' })
	element.loop = true
	await element.play()
	assert.equal(context._feedIds.size, 1)
	await sleep(200)

	const node = context.createMediaElementSource(element)
	assert.equal(context._feedIds.size, 0)
	const analyser = context.createAnalyser()
	node.connect(analyser)
	analyser.connect(context.destination)
	await sleep(300)
	const before = element.currentTime
	await sleep(200)
	assert.ok(element.currentTime !== before, `currentTime moves on the render thread (${before}, ${element.currentTime})`)
	const data = new Float32Array(analyser.fftSize)
	analyser.getFloatTimeDomainData(data)
	assert.ok(rms(data) > 0.03, `rms ${rms(data)}`)

	element.pause()
	await element.play()
	assert.equal(context._feedIds.size, 0, 'the default output does nothing for a feed that a node holds')
	element.pause()
	await context.close()
})

T.test("audio::media::video element", async (t) => {
	t.timeout(20e3)
	const context = silentOutput()
	const element = new audio.Video()
	await element.setSinkId({ type: 'none' })
	assert.ok(element instanceof audio.HTMLVideoElement)
	element.src = Path.join(assets, 'tone.wav')
	await element.play()
	assert.equal(context._feedIds.size, 1, 'plays through the default context')
	await sleep(300)
	assert.ok(element.currentTime > 0.1, `currentTime advanced to ${element.currentTime}`)
	element.pause()
	await context.close()
})

T.test("audio::media::setSinkId moves the element to another output", async (t) => {
	t.timeout(20e3)
	const element = new audio.Audio(Path.join(assets, 'tone.wav'))
	element.loop = true
	assert.equal(element.sinkId, '')
	await rejectsName(element.setSinkId(42), 'TypeError')
	await rejectsName(element.setSinkId('no such device'), 'NotFoundError')
	assert.equal(element.sinkId, '')

	const silent = silentOutput()
	const changed = element.setSinkId({ type: 'none' })
	assert.equal(element.sinkId, '', 'sinkId changes when the promise resolves')
	await changed
	assert.deepEqual(element.sinkId, { type: 'none' })
	await element.play()
	assert.equal(silent._feedIds.size, 1)

	const device = outputFor('')
	await element.setSinkId('')
	assert.equal(element.sinkId, '')
	assert.equal(silent._feedIds.size, 0, 'the old output lets go')
	assert.equal(device._feedIds.size, 1, 'the new output plays')
	await sleep(300)
	const before = element.currentTime
	await sleep(200)
	assert.ok(element.currentTime !== before, `currentTime moves on (${before}, ${element.currentTime})`)

	element.pause()
	await device.close()
	await silent.close()
})

T.test("audio::media::the default output stops when the element is collected", async (t) => {
	t.timeout(20e3)
	V8.setFlagsFromString('--expose-gc')
	const gc = Vm.runInNewContext('gc')
	const context = silentOutput()
	await (async () => {
		const element = new audio.Audio(Path.join(assets, 'tone.wav'))
		await element.setSinkId({ type: 'none' })
		await element.play()
		await sleep(100)
		element.pause()
	})()
	assert.equal(context._feedIds.size, 1)
	for (let i = 0; i < 10 && context._feedIds.size > 0; i++) {
		gc()
		await sleep(50)
	}
	assert.equal(context._feedIds.size, 0)
	await context.close()
})

T.test("audio::media::the default output drives the position", async (t) => {
	t.timeout(20e3)
	const context = silentOutput()
	const element = new audio.Audio(Path.join(assets, 'tone.wav'))
	await element.setSinkId({ type: 'none' })
	element.loop = true
	await element.play()
	assert.equal(context._feedIds.size, 1)
	await sleep(300)
	const before = element.currentTime
	await sleep(200)
	assert.ok(element.currentTime !== before, `the context drives the position (${before}, ${element.currentTime})`)
	element.pause()
	await context.close()
})

T.test("audio::media::stream source from an element", async (t) => {
	t.timeout(20e3)
	const context = silentContext()
	const element = new audio.Audio(Path.join(assets, 'tone.wav'))
	element.loop = true
	const stream = element.captureStream()
	assert.ok(stream instanceof audio.MediaStream)
	const node = context.createMediaStreamSource(stream)
	const read = listen(context, node)
	await element.play()
	await sleep(400)
	const before = element.currentTime
	await sleep(200)
	assert.ok(element.currentTime !== before, `currentTime moves on the render thread (${before}, ${element.currentTime})`)
	const data = read()
	assert.ok(rms(data) > 0.03, `rms ${rms(data)}`)
	near(dominantFrequency(data, RATE), 440, 8, 'the element plays through the stream')
	element.pause()
	await context.close()
})

T.test("audio::media::several nodes share an element in one context", async (t) => {
	t.timeout(20e3)
	const context = silentContext()
	const element = new audio.Audio(Path.join(assets, 'tone.wav'))
	element.loop = true
	element.volume = 0.5
	const [ track ] = element.captureStream().getAudioTracks()
	const reads = [
		listen(context, context.createMediaStreamSource(element.captureStream())),
		listen(context, context.createMediaStreamTrackSource(track.clone())),
		listen(context, context.createMediaElementSource(element)),
	]
	throwsName(() => context.createMediaElementSource(element), 'InvalidStateError')
	await element.play()
	await sleep(600)
	await context.suspend()
	const [ first, second, third ] = reads.map((read) => read())
	assert.ok(rms(first) > 0.03, `rms ${rms(first)}`)
	near(dominantFrequency(first, RATE), 440, 8)
	const maxDifference = (a, b, scale) => a.reduce((max, x, i) => Math.max(max, Math.abs(x - b[i] * scale)), 0)
	assert.equal(maxDifference(second, first, 1), 0, 'the stream sources hear the same sound')
	assert.ok(maxDifference(third, first, 0.5) < 1e-6, 'the element source hears it at the element\'s volume')
	element.pause()
	await context.close()
})

T.test("audio::media::an element source and a stream source in different contexts", async (t) => {
	t.timeout(20e3)
	const first = silentContext()
	const second = silentContext()
	const element = new audio.Audio(Path.join(assets, 'tone.wav'))
	element.loop = true
	element.volume = 0.5
	const readElement = listen(first, first.createMediaElementSource(element))
	const readStream = listen(second, second.createMediaStreamTrackSource(element.captureStream().getAudioTracks()[0]))
	throwsName(() => second.createMediaElementSource(element), 'InvalidStateError')
	await element.play()
	await sleep(600)
	const fromElement = rms(readElement())
	const fromStream = rms(readStream())
	assert.ok(fromStream > 0.03, `rms ${fromStream}`)
	near(fromElement / fromStream, 0.5, 0.05, 'only the element source follows the volume')
	element.pause()
	await first.close()
	await second.close()
})

T.test("audio::media::the default output plays next to a stream source", async (t) => {
	t.timeout(20e3)
	const context = silentOutput()
	const other = silentContext()
	const element = new audio.Audio(Path.join(assets, 'tone.wav'))
	await element.setSinkId({ type: 'none' })
	element.loop = true
	await element.play()
	assert.equal(context._feedIds.size, 1)
	await sleep(200)
	const read = listen(other, other.createMediaStreamSource(element.captureStream()))
	assert.equal(context._feedIds.size, 1, 'the stream source leaves the default output playing')
	await sleep(600)
	const before = element.currentTime
	await sleep(300)
	assert.ok((element.currentTime - before + 1) % 1 > 0.2, `currentTime moves on (${before}, ${element.currentTime})`)
	assert.ok(rms(read()) > 0.03, `stream source rms ${rms(read())}`)
	element.pause()
	await element.play()
	assert.equal(context._feedIds.size, 1)
	element.pause()
	await other.close()
	await context.close()
})

T.test("audio::media::closing one reader leaves the others playing", async (t) => {
	t.timeout(20e3)
	const context = silentOutput()
	const other = silentContext()
	const third = silentContext()
	const element = new audio.Audio(Path.join(assets, 'tone.wav'))
	await element.setSinkId({ type: 'none' })
	element.loop = true
	listen(other, other.createMediaStreamSource(element.captureStream()))
	const read = listen(third, third.createMediaStreamSource(element.captureStream()))
	await element.play()
	await sleep(300)
	await other.close()
	await sleep(300)
	const before = element.currentTime
	await sleep(300)
	assert.ok((element.currentTime - before + 1) % 1 > 0.2, `currentTime moves on (${before}, ${element.currentTime})`)
	assert.equal(context._feedIds.size, 1)
	assert.ok(rms(read()) > 0.03, `stream source rms ${rms(read())}`)
	element.pause()
	await third.close()
	await context.close()
})

T.test("audio::media::stream track source from an element", async (t) => {
	t.timeout(20e3)
	const context = silentContext()
	const element = new audio.Audio(Path.join(assets, 'tone.wav'))
	element.loop = true
	const node = context.createMediaStreamTrackSource(element.captureStream().getAudioTracks()[0])
	const read = listen(context, node)
	await element.play()
	await sleep(600)
	const data = read()
	assert.ok(rms(data) > 0.03, `rms ${rms(data)}`)
	element.pause()
	await context.close()
})

T.test("audio::media::stream destination and source", async (t) => {
	t.timeout(20e3)
	const context = silentContext()
	const source = context.createConstantSource()
	source.offset.value = 0.5
	const destination = context.createMediaStreamDestination()
	source.connect(destination)
	source.start()
	assert.ok(destination.stream instanceof audio.MediaStream)
	const track = destination.stream.getAudioTracks()[0]
	assert.equal(track.kind, 'audio')

	const mix = context.createGain()
	const streamSource = context.createMediaStreamSource(destination.stream)
	streamSource.connect(mix)
	const trackSource = context.createMediaStreamTrackSource(track)
	trackSource.connect(mix)
	const read = listen(context, mix)

	await sleep(500)
	const data = read()
	near(Math.min(...data), 1, 1e-6, 'stream round trip through two source nodes')
	near(Math.max(...data), 1, 1e-6, 'stream round trip through two source nodes')

	track.stop()
	assert.equal(track.readyState, 'ended')
	assert.equal(destination.stream.active, false)
	throwsName(() => context.createMediaStreamSource(new audio.MediaStream()), 'InvalidStateError')
	await context.close()
})

T.test("audio::media::stream destination resamples into contexts with other rates", async (t) => {
	t.timeout(20e3)
	const producer = silentContext()
	const oscillator = producer.createOscillator()
	oscillator.frequency.value = 1000
	const destination = producer.createMediaStreamDestination()
	oscillator.connect(destination)
	oscillator.start()

	const consumers = [ 32000, 44100, RATE, 96000 ].map((sampleRate) => {
		const context = new audio.AudioContext({ sinkId: { type: 'none' }, sampleRate })
		const read = listen(context, context.createMediaStreamSource(destination.stream))
		return { context, read }
	})

	await sleep(1000)
	for (const { context, read } of consumers) {
		const data = read()
		const rate = context.sampleRate
		near(dominantFrequency(data, rate, { size: 16384 }), 1000, 2 * rate / 16384, `frequency at ${rate}`)
		near(rms(data), Math.SQRT1_2, 0.02, `rms at ${rate}`)
		let jump = 0
		for (let i = 1; i < data.length - 1; i++) { jump = Math.max(jump, Math.abs(data[i + 1] - 2 * data[i] + data[i - 1])) }
		assert.ok(jump < 4 * (2 * Math.PI * 1000 / rate) ** 2, `discontinuity ${jump} at ${rate}`)
	}

	for (const { context } of consumers) { await context.close() }
	await producer.close()
})

T.test("audio::media::a stream destination track has a feed", async (t) => {
	t.timeout(20e3)
	const context = silentContext()
	const oscillator = context.createOscillator()
	oscillator.frequency.value = 1000
	const destination = context.createMediaStreamDestination()
	oscillator.connect(destination)
	oscillator.start()
	const [ track ] = destination.stream.getAudioTracks()
	assert.ok(track.feed instanceof SharedArrayBuffer)

	const reader = M.createAudioFeedReader(track.feed, { sampleRate: RATE })
	await sleep(500)
	const data = new Float32Array(8192)
	await reader.wait(data.length)
	assert.equal(reader.readInto([ data ]), data.length)
	near(dominantFrequency(data, RATE, { size: 8192 }), 1000, 2 * RATE / 8192, 'frequency')
	near(rms(data), Math.SQRT1_2, 0.05, 'rms')

	track.stop()
	reader.close()
	await context.close()
})

T.test("audio::media::an element plays a stream destination", async (t) => {
	t.timeout(20e3)
	const producer = silentContext()
	const oscillator = producer.createOscillator()
	oscillator.frequency.value = 1000
	const destination = producer.createMediaStreamDestination()
	oscillator.connect(destination)
	oscillator.start()

	const element = new audio.Audio()
	element.srcObject = destination.stream
	const consumer = silentContext()
	const read = listen(consumer, consumer.createMediaElementSource(element))
	await element.play()
	await sleep(1000)
	const data = read()
	near(dominantFrequency(data, RATE, { size: 16384 }), 1000, 2 * RATE / 16384, 'frequency')
	near(rms(data), Math.SQRT1_2, 0.05, 'rms')

	element.pause()
	await consumer.close()
	await producer.close()
})

T.test("audio::media::devices", async (t) => {
	t.timeout(20e3)
	const devices = audio.getMediaDevices()
	const list = await devices.enumerateDevices()
	assert.ok(Array.isArray(list))
	assert.ok(list.some((d) => d.kind === 'audiooutput'))
	await rejectsName(devices.getUserMedia({ video: true }), 'NotSupportedError')
	await rejectsName(devices.getUserMedia({}), 'TypeError')

	let stream
	try {
		stream = await devices.getUserMedia({ audio: true })
	}
	catch (error) {
		assert.ok([ 'NotFoundError', 'AbortError' ].includes(error.name), `unexpected ${error.name}: ${error.message}`)
		return
	}

	const context = silentContext()
	const node = context.createMediaStreamSource(stream)
	const analyser = context.createAnalyser()
	node.connect(analyser)
	await sleep(300)
	const data = new Float32Array(analyser.fftSize)
	analyser.getFloatTimeDomainData(data)
	assert.ok(data.every(Number.isFinite))
	const track = stream.getAudioTracks()[0]
	assert.ok(track.feed instanceof SharedArrayBuffer)
	const clone = track.clone()
	track.stop()
	assert.equal(clone.readyState, 'live')
	clone.stop()
	assert.equal(track.readyState, 'ended')
	assert.equal(clone.readyState, 'ended')
	await context.close()
})

const DEVICES = [ { id: 'default', device: null }, { id: 'recording:1', device: { id: 1 } }, { id: 'recording:2', device: { id: 2 } } ]

const overconstrained = (constraints, constraint) => {
	let thrown = null
	try { selectRecording(constraints, DEVICES) }
	catch (error) { thrown = error }
	assert.ok(thrown !== null, 'expected OverconstrainedError')
	assert.equal(thrown.name, 'OverconstrainedError')
	assert.ok(thrown instanceof DOMException)
	assert.equal(thrown.constraint, constraint)
}

T.test("audio::media::recording constraints", () => {
	const pick = (constraints) => {
		const { id, channels, sampleRate } = selectRecording(constraints, DEVICES)
		return { id, channels, sampleRate }
	}

	assert.deepEqual(pick({}), { id: 'default', channels: 1, sampleRate: 48000 })
	assert.equal(pick({ deviceId: 'recording:2' }).id, 'recording:2')
	assert.equal(pick({ deviceId: 'nope' }).id, 'default')
	assert.equal(pick({ deviceId: [ 'nope', 'recording:1' ] }).id, 'recording:1')
	assert.equal(pick({ deviceId: { exact: 'recording:1' } }).id, 'recording:1')
	assert.equal(pick({ deviceId: { exact: '' } }).id, 'default')
	assert.equal(pick({ deviceId: { exact: [ 'nope', 'recording:2' ] } }).id, 'recording:2')
	overconstrained({ deviceId: { exact: 'nope' } }, 'deviceId')

	assert.equal(pick({ channelCount: 2 }).channels, 2)
	assert.equal(pick({ channelCount: 20 }).channels, 8)
	assert.equal(pick({ channelCount: 0 }).channels, 1)
	assert.equal(pick({ channelCount: { ideal: 6, max: 4 } }).channels, 4)
	assert.equal(pick({ channelCount: { min: 3 } }).channels, 3)
	assert.equal(pick({ channelCount: { exact: 8 } }).channels, 8)
	overconstrained({ channelCount: { exact: 9 } }, 'channelCount')
	overconstrained({ channelCount: { min: 4, max: 2 } }, 'channelCount')
	overconstrained({ channelCount: { min: 2.2, max: 2.8 } }, 'channelCount')

	assert.equal(pick({ sampleRate: 44100 }).sampleRate, 48000)
	assert.equal(pick({ sampleRate: { min: 44100, max: 96000 } }).sampleRate, 48000)
	overconstrained({ sampleRate: { exact: 44100 } }, 'sampleRate')
	overconstrained({ sampleRate: { max: 44100 } }, 'sampleRate')

	assert.deepEqual(pick({ advanced: [ { channelCount: 2 } ] }), { id: 'default', channels: 2, sampleRate: 48000 })
	assert.equal(pick({ advanced: [ { deviceId: 'nope' }, { deviceId: 'recording:2' } ] }).id, 'recording:2')
	assert.equal(pick({ advanced: [ { channelCount: 9 }, { channelCount: { min: 5 } } ] }).channels, 5)
	assert.equal(pick({ channelCount: { max: 2 }, advanced: [ { channelCount: 4 } ] }).channels, 1)
})

T.test("audio::media::recording constraints are copied", () => {
	const constraints = { deviceId: [ 'a' ], channelCount: { ideal: 2, other: 1 }, echoCancellation: true, advanced: [ { sampleRate: 48000 }, 5 ] }
	const copy = copyConstraints(constraints)
	assert.deepEqual(copy, { deviceId: [ 'a' ], channelCount: { ideal: 2 }, advanced: [ { sampleRate: 48000 } ] })
	assert.ok(copy.deviceId !== constraints.deviceId)
})

T.test("audio::media::getUserMedia rejects impossible constraints", async (t) => {
	t.timeout(20e3)
	const devices = audio.getMediaDevices()
	assert.deepEqual(devices.getSupportedConstraints(), { deviceId: true, channelCount: true, sampleRate: true })
	const expected = require('@kmamal/sdl').audio.isAvailable() ? 'OverconstrainedError' : 'NotFoundError'
	await rejectsName(devices.getUserMedia({ audio: { deviceId: { exact: 'nope' } } }), expected)
	await rejectsName(devices.getUserMedia({ audio: { channelCount: { exact: 9 } } }), expected)
	await rejectsName(devices.getUserMedia({ audio: { sampleRate: { exact: 44100 } } }), expected)
})

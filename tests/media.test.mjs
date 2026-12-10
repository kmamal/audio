import T from '@kmamal/testing'
import Path from 'node:path'
import V8 from 'node:v8'
import Vm from 'node:vm'
import { audio, assets, assert, near, rms, dominantFrequency, throwsName, rejectsName, sleep, RATE } from './helpers.mjs'

const silentContext = () => new audio.AudioContext({ sinkId: { type: 'none' }, sampleRate: RATE })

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
	const context = silentContext()
	audio.setDefaultContext(context)

	const element = new audio.Audio(Path.join(assets, 'tone.wav'))
	assert.equal(element.paused, true)
	assert.equal(Number.isNaN(element.duration), true)
	const events = []
	for (const type of [ 'loadstart', 'loadedmetadata', 'canplaythrough', 'play', 'playing', 'pause', 'ended', 'timeupdate' ]) {
		element.addEventListener(type, () => { events.push(type) })
	}

	await element.play()
	near(element.duration, 1, 1e-3, 'duration')
	assert.equal(element.paused, false)
	assert.equal(context._players.size, 1, 'plays through the default context when not captured')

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
	assert.equal(context._players.size, 1, 'the default output outlives the playback')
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
	await rejectsName(missing.play(), 'AbortError')
	assert.equal(missing.error.code, audio.MediaError.MEDIA_ERR_NETWORK)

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
	assert.throws(() => audio.playMediaStream(element.captureStream(), context), TypeError)
})

T.test("audio::media::element source takes the feed from playMediaStream", async (t) => {
	t.timeout(20e3)
	const context = silentContext()
	audio.setDefaultContext(context)
	const element = new audio.Audio(Path.join(assets, 'tone.wav'))
	element.loop = true
	await element.play()
	assert.equal(context._players.size, 1)
	await sleep(200)

	const node = context.createMediaElementSource(element)
	assert.equal(context._players.size, 0)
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
	assert.equal(context._players.size, 0, 'playMediaStream does nothing for a feed that a node holds')
	element.pause()
	await context.close()
})

T.test("audio::media::video element", async (t) => {
	t.timeout(20e3)
	const context = silentContext()
	audio.setDefaultContext(context)
	const element = new audio.Video()
	assert.ok(element instanceof audio.HTMLVideoElement)
	element.src = Path.join(assets, 'tone.wav')
	await element.play()
	assert.equal(context._players.size, 1, 'plays through the default context')
	await sleep(300)
	assert.ok(element.currentTime > 0.1, `currentTime advanced to ${element.currentTime}`)
	element.pause()
	await context.close()
})

T.test("audio::media::the default output stops when the element is collected", async (t) => {
	t.timeout(20e3)
	V8.setFlagsFromString('--expose-gc')
	const gc = Vm.runInNewContext('gc')
	const context = silentContext()
	audio.setDefaultContext(context)
	await (async () => {
		const element = new audio.Audio(Path.join(assets, 'tone.wav'))
		await element.play()
		await sleep(100)
		element.pause()
	})()
	assert.equal(context._players.size, 1)
	for (let i = 0; i < 10 && context._players.size > 0; i++) {
		gc()
		await sleep(50)
	}
	assert.equal(context._players.size, 0)
	await context.close()
})

T.test("audio::media::playMediaStream", async (t) => {
	t.timeout(20e3)
	const context = silentContext()
	const element = new audio.Audio(Path.join(assets, 'tone.wav'))
	element.loop = true
	const stop = audio.playMediaStream(element.captureStream(), context)
	assert.equal(context._players.size, 1)
	await element.play()
	await sleep(300)
	const before = element.currentTime
	await sleep(200)
	assert.ok(element.currentTime !== before, `the context drives the position (${before}, ${element.currentTime})`)
	stop()
	stop()
	assert.equal(context._players.size, 0)
	element.pause()
	assert.throws(() => audio.playMediaStream(new ArrayBuffer(8), context), TypeError)
	assert.throws(() => audio.playMediaStream(new audio.MediaStream(), context), TypeError)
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
	const context = silentContext()
	audio.setDefaultContext(context)
	const other = silentContext()
	const element = new audio.Audio(Path.join(assets, 'tone.wav'))
	element.loop = true
	await element.play()
	assert.equal(context._players.size, 1)
	await sleep(200)
	const read = listen(other, other.createMediaStreamSource(element.captureStream()))
	assert.equal(context._players.size, 1, 'the stream source leaves the default output playing')
	await sleep(600)
	const before = element.currentTime
	await sleep(300)
	assert.ok((element.currentTime - before + 1) % 1 > 0.2, `currentTime moves on (${before}, ${element.currentTime})`)
	assert.ok(rms(read()) > 0.03, `stream source rms ${rms(read())}`)
	element.pause()
	await element.play()
	assert.equal(context._players.size, 1)
	element.pause()
	await other.close()
	await context.close()
})

T.test("audio::media::closing one reader leaves the others playing", async (t) => {
	t.timeout(20e3)
	const context = silentContext()
	audio.setDefaultContext(context)
	const other = silentContext()
	const third = silentContext()
	const element = new audio.Audio(Path.join(assets, 'tone.wav'))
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
	assert.equal(context._players.size, 1)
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
	const clone = track.clone()
	track.stop()
	assert.equal(clone.readyState, 'live')
	clone.stop()
	assert.equal(track.readyState, 'ended')
	assert.equal(clone.readyState, 'ended')
	await context.close()
})

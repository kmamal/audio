# API Reference

## Contents

- [API](#api)
  - [class BaseAudioContext](#class-baseaudiocontext)
  - [class AudioContext](#class-audiocontext)
  - [class OfflineAudioContext](#class-offlineaudiocontext)
  - [class OfflineAudioCompletionEvent](#class-offlineaudiocompletionevent)
  - [class AudioRenderCapacity](#class-audiorendercapacity)
  - [class AudioRenderCapacityEvent](#class-audiorendercapacityevent)
  - [class AudioPlaybackStats](#class-audioplaybackstats)
  - [class AudioNode](#class-audionode)
  - [class AudioParam](#class-audioparam)
  - [class AudioParamMap](#class-audioparammap)
  - [class AudioDestinationNode](#class-audiodestinationnode)
  - [class AudioListener](#class-audiolistener)
  - [class AudioBuffer](#class-audiobuffer)
  - [class AudioScheduledSourceNode](#class-audioscheduledsourcenode)
  - [class AudioBufferSourceNode](#class-audiobuffersourcenode)
  - [class OscillatorNode](#class-oscillatornode)
  - [class PeriodicWave](#class-periodicwave)
  - [class ConstantSourceNode](#class-constantsourcenode)
  - [class MediaElementAudioSourceNode](#class-mediaelementaudiosourcenode)
  - [class MediaStreamAudioSourceNode](#class-mediastreamaudiosourcenode)
  - [class MediaStreamTrackAudioSourceNode](#class-mediastreamtrackaudiosourcenode)
  - [class MediaStreamAudioDestinationNode](#class-mediastreamaudiodestinationnode)
  - [class AnalyserNode](#class-analysernode)
  - [class BiquadFilterNode](#class-biquadfilternode)
  - [class ChannelMergerNode](#class-channelmergernode)
  - [class ChannelSplitterNode](#class-channelsplitternode)
  - [class ConvolverNode](#class-convolvernode)
  - [class DelayNode](#class-delaynode)
  - [class DynamicsCompressorNode](#class-dynamicscompressornode)
  - [class GainNode](#class-gainnode)
  - [class IIRFilterNode](#class-iirfilternode)
  - [class PannerNode](#class-pannernode)
  - [class StereoPannerNode](#class-stereopannernode)
  - [class WaveShaperNode](#class-waveshapernode)
  - [class AudioWorklet](#class-audioworklet)
  - [class AudioWorkletNode](#class-audioworkletnode)
  - [class AudioWorkletProcessor](#class-audioworkletprocessor)
  - [registerProcessor(name, processorCtor)](#registerprocessorname-processorctor)
  - [class ScriptProcessorNode](#class-scriptprocessornode)
  - [class AudioProcessingEvent](#class-audioprocessingevent)
  - [getMediaDevices()](#getmediadevices)
  - [class MediaDevices](#class-mediadevices)
  - [class MediaStream](#class-mediastream)
  - [class MediaStreamTrack](#class-mediastreamtrack)
  - [class Audio](#class-audio)
  - [class HTMLAudioElement](#class-htmlaudioelement)
  - [class Video](#class-video)
  - [class HTMLVideoElement](#class-htmlvideoelement)
  - [class HTMLMediaElement](#class-htmlmediaelement)
  - [class MediaError](#class-mediaerror)
  - [playMediaStream(stream[, context])](#playmediastreamstream-context)
  - [getDefaultContext()](#getdefaultcontext)
  - [setDefaultContext(context)](#setdefaultcontextcontext)
  - [decodeAudio(data)](#decodeaudiodata)
  - [configure(options)](#configureoptions)
- [Threads](#threads)

## API

### `class BaseAudioContext`

Works like [`BaseAudioContext` in the browser](https://developer.mozilla.org/en-US/docs/Web/API/BaseAudioContext).

### `class AudioContext`

Works like [`AudioContext` in the browser](https://developer.mozilla.org/en-US/docs/Web/API/AudioContext) with the following exceptions:

- There is no autoplay policy, so it starts `running` as soon as it is created.
- Playback device ids are `default` or `playback:<id>`, where `<id>` is SDL's id for the device, so unlike the random per-origin ids of browsers they are the same in every process and can be hard-coded.

### `class OfflineAudioContext`

Works like [`OfflineAudioContext` in the browser](https://developer.mozilla.org/en-US/docs/Web/API/OfflineAudioContext) with the following exceptions:

- It can use processors registered with `registerProcessor()` on your own thread, without `audioWorklet.addModule()`.
- It has `createMediaElementSource()`, `createMediaStreamSource()`, `createMediaStreamTrackSource()` and `createMediaStreamDestination()`, so elements can be rendered faster than real time.
  A microphone track only gives it the sound that has arrived from the device, which is mostly silence when it renders faster than real time.

### `class OfflineAudioCompletionEvent`

Works like [`OfflineAudioCompletionEvent` in the browser](https://developer.mozilla.org/en-US/docs/Web/API/OfflineAudioCompletionEvent).

### `class AudioRenderCapacity`

Works like [`AudioRenderCapacity` in the spec](https://webaudio.github.io/web-audio-api/#AudioRenderCapacity).

### `class AudioRenderCapacityEvent`

Works like [`AudioRenderCapacityEvent` in the spec](https://webaudio.github.io/web-audio-api/#AudioRenderCapacityEvent).

### `class AudioPlaybackStats`

Works like [`AudioPlaybackStats` in the spec](https://webaudio.github.io/web-audio-api/#AudioPlaybackStats).

### `class AudioNode`

Works like [`AudioNode` in the browser](https://developer.mozilla.org/en-US/docs/Web/API/AudioNode).

### `class AudioParam`

Works like [`AudioParam` in the browser](https://developer.mozilla.org/en-US/docs/Web/API/AudioParam).

### `class AudioParamMap`

Works like [`AudioParamMap` in the browser](https://developer.mozilla.org/en-US/docs/Web/API/AudioParamMap).

### `class AudioDestinationNode`

Works like [`AudioDestinationNode` in the browser](https://developer.mozilla.org/en-US/docs/Web/API/AudioDestinationNode).

### `class AudioListener`

Works like [`AudioListener` in the browser](https://developer.mozilla.org/en-US/docs/Web/API/AudioListener).

### `class AudioBuffer`

Works like [`AudioBuffer` in the browser](https://developer.mozilla.org/en-US/docs/Web/API/AudioBuffer) with the following exceptions:

- When a source starts, the arrays returned by `getChannelData()` before the start are not detached, as they are in Firefox.
  They keep their values, writes to them no longer reach the buffer, and the next `getChannelData()` returns a fresh copy.

### `class AudioScheduledSourceNode`

Works like [`AudioScheduledSourceNode` in the browser](https://developer.mozilla.org/en-US/docs/Web/API/AudioScheduledSourceNode).

### `class AudioBufferSourceNode`

Works like [`AudioBufferSourceNode` in the browser](https://developer.mozilla.org/en-US/docs/Web/API/AudioBufferSourceNode).

### `class OscillatorNode`

Works like [`OscillatorNode` in the browser](https://developer.mozilla.org/en-US/docs/Web/API/OscillatorNode).

### `class PeriodicWave`

Works like [`PeriodicWave` in the browser](https://developer.mozilla.org/en-US/docs/Web/API/PeriodicWave).

### `class ConstantSourceNode`

Works like [`ConstantSourceNode` in the browser](https://developer.mozilla.org/en-US/docs/Web/API/ConstantSourceNode).

### `class MediaElementAudioSourceNode`

Works like [`MediaElementAudioSourceNode` in the browser](https://developer.mozilla.org/en-US/docs/Web/API/MediaElementAudioSourceNode) with the following exceptions:

- An element can only be the source of one node, whether through `createMediaElementSource()`, `createMediaStreamSource()` or `createMediaStreamTrackSource()`, and a second one throws `InvalidStateError`.

### `class MediaStreamAudioSourceNode`

Works like [`MediaStreamAudioSourceNode` in the browser](https://developer.mozilla.org/en-US/docs/Web/API/MediaStreamAudioSourceNode) with the following exceptions:

- It accepts the stream of an element's `captureStream()`, and then takes over the element's sound as a [`MediaElementAudioSourceNode`](#class-mediaelementaudiosourcenode) does.
- The stream of a `MediaStreamAudioDestinationNode` is not resampled when the two contexts have different sample rates.

### `class MediaStreamTrackAudioSourceNode`

Works like [`MediaStreamTrackAudioSourceNode` in the browser](https://developer.mozilla.org/en-US/docs/Web/API/MediaStreamTrackAudioSourceNode) with the exceptions of [`MediaStreamAudioSourceNode`](#class-mediastreamaudiosourcenode).

### `class MediaStreamAudioDestinationNode`

Works like [`MediaStreamAudioDestinationNode` in the browser](https://developer.mozilla.org/en-US/docs/Web/API/MediaStreamAudioDestinationNode).

### `class AnalyserNode`

Works like [`AnalyserNode` in the browser](https://developer.mozilla.org/en-US/docs/Web/API/AnalyserNode).

### `class BiquadFilterNode`

Works like [`BiquadFilterNode` in the browser](https://developer.mozilla.org/en-US/docs/Web/API/BiquadFilterNode).

### `class ChannelMergerNode`

Works like [`ChannelMergerNode` in the browser](https://developer.mozilla.org/en-US/docs/Web/API/ChannelMergerNode).

### `class ChannelSplitterNode`

Works like [`ChannelSplitterNode` in the browser](https://developer.mozilla.org/en-US/docs/Web/API/ChannelSplitterNode).

### `class ConvolverNode`

Works like [`ConvolverNode` in the browser](https://developer.mozilla.org/en-US/docs/Web/API/ConvolverNode).

### `class DelayNode`

Works like [`DelayNode` in the browser](https://developer.mozilla.org/en-US/docs/Web/API/DelayNode).

### `class DynamicsCompressorNode`

Works like [`DynamicsCompressorNode` in the browser](https://developer.mozilla.org/en-US/docs/Web/API/DynamicsCompressorNode).

### `class GainNode`

Works like [`GainNode` in the browser](https://developer.mozilla.org/en-US/docs/Web/API/GainNode).

### `class IIRFilterNode`

Works like [`IIRFilterNode` in the browser](https://developer.mozilla.org/en-US/docs/Web/API/IIRFilterNode).

### `class PannerNode`

Works like [`PannerNode` in the browser](https://developer.mozilla.org/en-US/docs/Web/API/PannerNode).

### `class StereoPannerNode`

Works like [`StereoPannerNode` in the browser](https://developer.mozilla.org/en-US/docs/Web/API/StereoPannerNode).

### `class WaveShaperNode`

Works like [`WaveShaperNode` in the browser](https://developer.mozilla.org/en-US/docs/Web/API/WaveShaperNode).

### `class AudioWorklet`

Works like [`AudioWorklet` in the browser](https://developer.mozilla.org/en-US/docs/Web/API/AudioWorklet) with the following exceptions:

- `addModule()` loads files through the [`fetch`](#configureoptions) function, so local paths work.
- Each context has its own `AudioWorkletGlobalScope`, so two contexts can register different processors under the same name.
  `context.audioWorklet.port` talks to the global `port` of that scope.
- When a context renders on your own thread, modules that use `import` or `export` only get their own scope under `node --experimental-vm-modules`.
  Without the flag they share one registry.

### `class AudioWorkletNode`

Works like [`AudioWorkletNode` in the browser](https://developer.mozilla.org/en-US/docs/Web/API/AudioWorkletNode).

### `class AudioWorkletProcessor`

Works like [`AudioWorkletProcessor` in the browser](https://developer.mozilla.org/en-US/docs/Web/API/AudioWorkletProcessor), but is also exported, for processors on your own thread.

### `registerProcessor(name, processorCtor)`

Works like [`registerProcessor()` in the browser](https://developer.mozilla.org/en-US/docs/Web/API/AudioWorkletGlobalScope/registerProcessor), but is also exported, for processors on your own thread.
These are only available to an `OfflineAudioContext`, or to every context after `configure({ workers: false })`.

### `class ScriptProcessorNode`

Works like [`ScriptProcessorNode` in the browser](https://developer.mozilla.org/en-US/docs/Web/API/ScriptProcessorNode) with the following exceptions:

- The output of `onaudioprocess` is played at the event's `playbackTime`, one buffer after the input was collected, and a buffer that arrives after that time is dropped.
- A node with an `audioprocess` listener is not garbage collected while its context is open, as in Chrome.

### `class AudioProcessingEvent`

Works like [`AudioProcessingEvent` in the browser](https://developer.mozilla.org/en-US/docs/Web/API/AudioProcessingEvent).

### `getMediaDevices()`

Returns the [`MediaDevices`](#class-mediadevices) object, which browsers have as `navigator.mediaDevices`.

### `class MediaDevices`

Works like [`MediaDevices` in the browser](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices) with the following exceptions:

- There are no permission prompts, so `enumerateDevices()` always returns labels and `getUserMedia()` opens the microphone at once.
- Recording device ids are `default` or `recording:<id>`, where `<id>` is SDL's id for the device, so unlike the random per-origin ids of browsers they are the same in every process and can be hard-coded.
- Only audio is captured, and a `video` constraint rejects.
- Microphone tracks honour only the `deviceId` and `channelCount` constraints, with up to 8 channels.

### `class MediaStream`

The [`MediaStream`](https://github.com/kmamal/media-elements/tree/main/docs/api-reference.md#class-mediastream) of `@kmamal/media-elements`.

### `class MediaStreamTrack`

The [`MediaStreamTrack`](https://github.com/kmamal/media-elements/tree/main/docs/api-reference.md#class-mediastreamtrack) of `@kmamal/media-elements`, with the following additions:

- Tracks from the microphone and from a `MediaStreamAudioDestinationNode` have `feed` and `control` set to `null`.

### `class Audio`

Works like the [`Audio`](https://github.com/kmamal/media-elements/tree/main/docs/api-reference.md#class-audio) of `@kmamal/media-elements` with the following exceptions:

- Each `play()` plays it through the [default context](#getdefaultcontext), on the default playback device, unless `createMediaElementSource()`, `createMediaStreamSource()` with `element.captureStream()`, or [`playMediaStream()`](#playmediastreamstream-context) has already taken it over.
- Its `currentTime` follows what its context has played, so on an `OfflineAudioContext` it advances with the rendering.
- It loads files through the [`fetch` and `resolve`](#configureoptions) functions of `configure()`, unless its options give its own.

### `class HTMLAudioElement`

The [`HTMLAudioElement`](https://github.com/kmamal/media-elements/tree/main/docs/api-reference.md#class-htmlaudioelement) of `@kmamal/media-elements`, which produces no sound by itself.

### `class Video`

Works like the [`Video`](https://github.com/kmamal/media-elements/tree/main/docs/api-reference.md#class-video) of `@kmamal/media-elements` with the same exceptions as [`Audio`](#class-audio).

### `class HTMLVideoElement`

The [`HTMLVideoElement`](https://github.com/kmamal/media-elements/tree/main/docs/api-reference.md#class-htmlvideoelement) of `@kmamal/media-elements`, which produces no sound by itself.

### `class HTMLMediaElement`

The [`HTMLMediaElement`](https://github.com/kmamal/media-elements/tree/main/docs/api-reference.md#class-htmlmediaelement) of `@kmamal/media-elements`, which produces no sound by itself.

### `class MediaError`

The [`MediaError`](https://github.com/kmamal/media-elements/tree/main/docs/api-reference.md#class-mediaerror) of `@kmamal/media-elements`.

### `playMediaStream(stream[, context])`

Plays the first audio track of `stream` that has a `feed`, such as that of `element.captureStream()`, into `context`, which can be any context, offline ones included, and defaults to the [default context](#getdefaultcontext).
Returns a function that stops it.
A second call for the same feed stops the first, and a call for a feed that a node holds does nothing.
It keeps playing while the element is paused, and stops when the stream is garbage-collected.

### `getDefaultContext()`

Returns the `AudioContext` that `Audio` elements play through, and creates a new one if there is none or it was closed.

### `setDefaultContext(context)`

Replaces the context that [`getDefaultContext()`](#getdefaultcontext) returns, and `null` makes the next `getDefaultContext()` create a fresh one.

### `decodeAudio(data)`

Decodes an `ArrayBuffer` or a view of one, and resolves to `{ channelData, sampleRate }`, with one `Float32Array` per channel at the file's own sample rate.
Unlike `decodeAudioData()`, it needs no context and does not resample.

### `configure(options)`

Sets global options, all of which are optional:

- `fetch(url, init)` loads files for `Audio` elements and `audioWorklet.addModule()`, and must return a `Response`.
  For elements it should honour `Range` requests.
  By default, local paths and `file:` URLs are read from disk, and other URLs go through the global Node.js `fetch`.
- `resolve(src)` returns the local path for an element's source, or `null` for one that has to be fetched.
  By default `file:` URLs and everything that is not an `http:`, `https:`, `data:` or `blob:` URL are paths, with relative paths resolved against the working directory.
- `workers: false` renders every context on your own thread, as described under [Threads](#threads).

Passing `null` for `fetch` or `resolve` restores the default.

```js
const { configure } = require('@kmamal/audio')

configure({
	resolve: (src) => src.startsWith('assets/') ? Path.join(assetDir, src.slice(7)) : null,
	fetch: (url, init) => fetch(url, { ...init, headers: { ...init?.headers, authorization: token } }),
})
```

## Threads

All `AudioContext`s render on a shared background thread, and the `AudioWorklet` processors run there too.
Your code, including `onaudioprocess` of a `ScriptProcessorNode`, runs on your own thread.
An `OfflineAudioContext` renders on the thread that created it.

To render everything on your own thread instead, call `configure({ workers: false })` before creating any context or element.
That is the default inside a `worker_thread`.

To use contexts in a worker, the main thread must require `@kmamal/sdl` before the worker opens a device:

```js
// main.js
require('@kmamal/sdl')
const { Worker } = require('node:worker_threads')
new Worker('./synth.js')

// synth.js
const { AudioContext } = require('@kmamal/audio')
const context = new AudioContext()
```

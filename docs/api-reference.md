# API Reference

## Contents

- [Sink IDs](#sink-ids)
- [Options](#options)
  - [resolve(src)](#resolvesrc)
  - [fetch(url, init)](#fetchurl-init)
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
- [Threads](#threads)

## Sink IDs

The `sinkId` of an [`AudioContext`](#class-audiocontext), [`Audio`](#class-audio) or [`Video`](#class-video) picks the device it plays to:

- `''` or `'default'` plays to the system's default playback device.
- `'playback:<id>'` plays to a specific device, where `<id>` is SDL's id for the device.
  These are the `deviceId`s that [`enumerateDevices()`](#class-mediadevices) returns for `audiooutput` devices.
  Unlike the random per-origin ids of browsers, they are the same in every process and can be hard-coded.
- `{ type: 'none' }` plays to no device, so the sound is rendered in real time and then discarded.

Recording devices have ids of the same form, `'default'` or `'recording:<id>'`.
They are the `deviceId`s that `enumerateDevices()` returns for `audioinput` devices, and `getUserMedia()` accepts them in its `deviceId` constraint.

## Options

The [`Audio`](#class-audio) and [`Video`](#class-video) classes can be directly constructed using the `new` operator and passing an `options` object at the end, for example `new Audio(src, options)` and `new Video(options)`.
The options of [`AudioContext`](#class-audiocontext) and [`OfflineAudioContext`](#class-offlineaudiocontext) take the same two functions, which they use for the modules of [`audioWorklet.addModule()`](#class-audioworklet).

- `options: <object>`
  - [`resolve(src): <function>`](#resolvesrc) Decides which sources are local files. Default: paths and `file:` URLs are local
  - [`fetch(url, init): <function>`](#fetchurl-init) Loads the sources that are not local files. Default: the global Node.js `fetch`

**Example:**

```js
const video = new Video({
	resolve: (src) => src.startsWith('assets/') ? Path.join(assetDir, src.slice(7)) : null,
	fetch: (url, init) => fetch(url, { ...init, headers: { ...init.headers, authorization: token } }),
})
video.src = 'assets/movie.webm'
```

### `resolve(src)`

- `src: <string>` The element's `src`, exactly as it was set.
- Returns: `<string>|<null>` The path of a local file, or `null` for a source that has to be fetched.

Called each time the element starts loading a source.
A local file is opened by path and read on the decoder's thread, while any other source goes through [`fetch`](#fetchurl-init).

By default `file:` URLs and everything that is not an `http:`, `https:`, `data:` or `blob:` URL are paths.
Paths are percent-decoded when they can be, and relative paths are resolved against the working directory.

### `fetch(url, init)`

- `url: <string>` The element's `src`, exactly as it was set.
- `init: <object>`
  - `headers: <object>` Holds a `Range` header, such as `bytes=0-`.
  - `signal: <AbortSignal>` Aborts the request when a seek starts a new one or the source is unloaded.
- Returns: `<Promise<Response>>` A `Response`, or any object with its `ok`, `status` and `headers.get()`, and either `body` or `arrayBuffer()`.

Called to load a source that [`resolve`](#resolvesrc) did not turn into a path, first from the start and then again from the offset of each seek outside the downloaded part.
It should honour `Range` requests: a `206` response with a `Content-Range` header makes the whole file seekable, while a `200` response is played as a stream, as described under the [`HTMLMediaElement`](https://github.com/kmamal/media-elements/tree/main/docs/api-reference.md#class-htmlmediaelement) of `@kmamal/media-elements`.

A context calls `resolve` with the URL passed to `addModule()`, and the `import`s of its modules are resolved against the module's own URL without it.
A context calls `fetch` with only a `url` to load the `http:` and `https:` modules and `import`s, and reads the `ok`, `status` and `text()` of the response.

## API

### `class BaseAudioContext`

Works like [`BaseAudioContext` in the browser](https://developer.mozilla.org/en-US/docs/Web/API/BaseAudioContext).

### `class AudioContext`

Works like [`AudioContext` in the browser](https://developer.mozilla.org/en-US/docs/Web/API/AudioContext) with the following exceptions:

- Its options also take the extra fields described in [Options](#options).
- Its `sinkId` takes the values described in [Sink IDs](#sink-ids).
- There is no autoplay policy, so it starts `running` as soon as it is created.

### `class OfflineAudioContext`

Works like [`OfflineAudioContext` in the browser](https://developer.mozilla.org/en-US/docs/Web/API/OfflineAudioContext) with the following exceptions:

- Its options also take the extra fields described in [Options](#options).

### `class OfflineAudioCompletionEvent`

Works like [`OfflineAudioCompletionEvent` in the browser](https://developer.mozilla.org/en-US/docs/Web/API/OfflineAudioCompletionEvent).

### `class AudioRenderCapacity`

Works like [`AudioRenderCapacity` in the spec](https://webaudio.github.io/web-audio-api/#AudioRenderCapacity).

### `class AudioRenderCapacityEvent`

Works like [`AudioRenderCapacityEvent` in the spec](https://webaudio.github.io/web-audio-api/#AudioRenderCapacityEvent).

### `class AudioPlaybackStats`

Works like [`AudioPlaybackStats` in the browser](https://developer.mozilla.org/en-US/docs/Web/API/AudioPlaybackStats).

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

Works like [`AudioBuffer` in the browser](https://developer.mozilla.org/en-US/docs/Web/API/AudioBuffer).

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

Works like [`MediaElementAudioSourceNode` in the browser](https://developer.mozilla.org/en-US/docs/Web/API/MediaElementAudioSourceNode).

### `class MediaStreamAudioSourceNode`

Works like [`MediaStreamAudioSourceNode` in the browser](https://developer.mozilla.org/en-US/docs/Web/API/MediaStreamAudioSourceNode).

### `class MediaStreamTrackAudioSourceNode`

Works like [`MediaStreamTrackAudioSourceNode` in the browser](https://developer.mozilla.org/en-US/docs/Web/API/MediaStreamTrackAudioSourceNode).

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

- `addModule()` and the `import`s of its modules load local files and URLs through the [`resolve`](#resolvesrc) and [`fetch`](#fetchurl-init) options of the context.

### `class AudioWorkletNode`

Works like [`AudioWorkletNode` in the browser](https://developer.mozilla.org/en-US/docs/Web/API/AudioWorkletNode).

### `class ScriptProcessorNode`

Works like [`ScriptProcessorNode` in the browser](https://developer.mozilla.org/en-US/docs/Web/API/ScriptProcessorNode).

### `class AudioProcessingEvent`

Works like [`AudioProcessingEvent` in the browser](https://developer.mozilla.org/en-US/docs/Web/API/AudioProcessingEvent).

### `getMediaDevices()`

Returns the [`MediaDevices`](#class-mediadevices) object, which browsers have as `navigator.mediaDevices`.

### `class MediaDevices`

Works like [`MediaDevices` in the browser](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices) with the following exceptions:

- Device ids are described in [Sink IDs](#sink-ids).
- There are no permission prompts, so `enumerateDevices()` always returns labels and `getUserMedia()` opens the microphone at once.

### `class MediaStream`

The [`MediaStream`](https://github.com/kmamal/media-elements/tree/main/docs/api-reference.md#class-mediastream) of `@kmamal/media-elements`.

### `class MediaStreamTrack`

The [`MediaStreamTrack`](https://github.com/kmamal/media-elements/tree/main/docs/api-reference.md#class-mediastreamtrack) of `@kmamal/media-elements`.

### `class Audio`

Works like the [`Audio`](https://github.com/kmamal/media-elements/tree/main/docs/api-reference.md#class-audio) of `@kmamal/media-elements`, but also plays its sound, to the device chosen with `setSinkId()` (see [Sink IDs](#sink-ids)).
Its options take `resolve` and `fetch`, described in [Options](#options).

### `class HTMLAudioElement`

The [`HTMLAudioElement`](https://github.com/kmamal/media-elements/tree/main/docs/api-reference.md#class-htmlaudioelement) of `@kmamal/media-elements`, which produces no sound by itself.

### `class Video`

Works like the [`Video`](https://github.com/kmamal/media-elements/tree/main/docs/api-reference.md#class-video) of `@kmamal/media-elements` and plays its sound like [`Audio`](#class-audio).

### `class HTMLVideoElement`

The [`HTMLVideoElement`](https://github.com/kmamal/media-elements/tree/main/docs/api-reference.md#class-htmlvideoelement) of `@kmamal/media-elements`, which produces no sound by itself.

### `class HTMLMediaElement`

The [`HTMLMediaElement`](https://github.com/kmamal/media-elements/tree/main/docs/api-reference.md#class-htmlmediaelement) of `@kmamal/media-elements`, which produces no sound by itself.

### `class MediaError`

The [`MediaError`](https://github.com/kmamal/media-elements/tree/main/docs/api-reference.md#class-mediaerror) of `@kmamal/media-elements`.

## Threads

To use `@kmamal/audio` in a worker, the main thread must also first require `@kmamal/audio`:

```js
// main.js
require('@kmamal/audio')
const { Worker } = require('node:worker_threads')
new Worker('./synth.js')

// synth.js
const { AudioContext } = require('@kmamal/audio')
const context = new AudioContext()
```

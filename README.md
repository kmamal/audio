# @kmamal/audio

Web Audio API for Node.js.
Uses [`@kmamal/sdl`](https://github.com/kmamal/node-sdl) for playback and recording.
Uses FFmpeg for decoding via [`@kmamal/media-decoders`](https://github.com/kmamal/media-decoders).

Supported formats are the ones that the installed [`@kmamal/media-decoders`](https://github.com/kmamal/media-decoders) can read. See also that package's section on [patented codecs](https://github.com/kmamal/media-decoders#patented-codecs).

## Installation

```sh
npm install @kmamal/audio
```

This package depends on `@kmamal/sdl` and `@kmamal/media-decoders`, both of which come with prebuilt binaries in a separate package for each platform, which npm installs automatically as optional dependencies.
On a platform without prebuilt binaries, build them from source by following the instructions of [`@kmamal/sdl`](https://github.com/kmamal/node-sdl/blob/master/docs/building-from-source.md) and [`@kmamal/media-decoders`](https://github.com/kmamal/media-decoders/blob/main/docs/building-from-source.md).
Don't install with `--omit=optional`, since that leaves out the binaries.

## Examples

```js
const { AudioContext, Audio } = require('@kmamal/audio')

const context = new AudioContext()
const oscillator = context.createOscillator()
const gain = context.createGain()
gain.gain.value = 0.2
oscillator.connect(gain).connect(context.destination)
oscillator.start()
oscillator.stop(context.currentTime + 1)

const song = new Audio('music.mp3')
song.loop = true
song.play()
```

Microphone input goes through `getMediaDevices()`:

```js
const { AudioContext, getMediaDevices } = require('@kmamal/audio')

const context = new AudioContext()
const stream = await getMediaDevices().getUserMedia({ audio: true })
context.createMediaStreamSource(stream).connect(context.destination)
```

## Documentation

The full [API Reference](https://github.com/kmamal/audio/tree/master/docs/api-reference.md) documents every function.

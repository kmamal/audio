const Fs = require('node:fs/promises')
const Path = require('node:path')
const { fileURLToPath } = require('node:url')

const REMOTE = /^(?:https?|data|blob):/iu

const MIME_TYPES = {
	'.wav': 'audio/wav',
	'.mp3': 'audio/mpeg',
	'.ogg': 'audio/ogg',
	'.oga': 'audio/ogg',
	'.opus': 'audio/ogg',
	'.flac': 'audio/flac',
	'.aif': 'audio/aiff',
	'.aiff': 'audio/aiff',
	'.js': 'text/javascript',
	'.mjs': 'text/javascript',
}

const nativeFetch = globalThis.fetch

const decodePath = (location) => {
	try { return decodeURIComponent(location) }
	catch { return location }
}

const defaultResolve = (src) => {
	const location = String(src)
	if (REMOTE.test(location)) { return null }
	if (location.startsWith('file:')) { return fileURLToPath(location) }
	return Path.resolve(decodePath(location))
}

const defaultFetch = async (url, init) => {
	const location = String(url)
	const filePath = defaultResolve(location)
	if (filePath === null) { return nativeFetch(location, init) }

	try {
		const buffer = await Fs.readFile(filePath)
		const type = MIME_TYPES[Path.extname(filePath).toLowerCase()] ?? 'application/octet-stream'
		return new Response(buffer, { status: 200, headers: { 'content-type': type } })
	}
	catch (error) {
		return new Response(null, { status: error.code === 'ENOENT' ? 404 : 500, statusText: error.message })
	}
}

let localRendering = false

const setLocalRendering = (value) => { localRendering = value }

const rendersLocally = () => localRendering

const checkFetch = (fetch) => {
	if (fetch !== undefined && fetch !== null && typeof fetch !== 'function') { throw new TypeError("fetch must be a function") }
	return fetch ?? defaultFetch
}

const checkResolve = (resolve) => {
	if (resolve !== undefined && resolve !== null && typeof resolve !== 'function') { throw new TypeError("resolve must be a function") }
	return resolve ?? defaultResolve
}

module.exports = {
	defaultFetch,
	checkFetch,
	checkResolve,
	setLocalRendering,
	rendersLocally,
}

class Sink {
	get kind () { return 'null' }
	get drivesPump () { return false }
	get underruns () { return undefined }
	get bufferedFrames () { return 0 }
	get queuedFrames () { return 0 }

	writeBlock () {}
	play () {}
	pause () {}
	close () {}
}

module.exports = { Sink }

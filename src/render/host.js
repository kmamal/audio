const { construct } = require('./processors')
const { Transfer } = require('./processor')
const { REF } = require('../remote/shared')

const settle = (result) => {
	if (result instanceof Promise) { result.catch(() => {}) }
}

class RenderHost {
	constructor (send) {
		this._send = send
		this._registry = new Map()
		this._outbox = []
		this._outTransfer = []
		this._scheduled = false
		this._hostRequests = new Map()
		this._nextHostRequest = 1
	}

	_flush () {
		this._scheduled = false
		if (this._outbox.length === 0) { return }
		const messages = this._outbox
		const transfer = this._outTransfer
		this._outbox = []
		this._outTransfer = []
		this._send(messages, transfer)
	}

	_post (message, transfer) {
		this._outbox.push(message)
		if (transfer) { this._outTransfer.push(...transfer) }
		if (this._scheduled) { return }
		this._scheduled = true
		queueMicrotask(() => { this._flush() })
	}

	emit (id, type, data, transfer, urgent) {
		this._post({ id, type, data }, transfer)
		if (urgent) { this._flush() }
	}

	hostRequest (type, payload) {
		return new Promise((resolve, reject) => {
			const id = this._nextHostRequest++
			this._hostRequests.set(id, { resolve, reject })
			this._post({ hostRequest: id, type, payload })
		})
	}

	_hostReply ({ id, result, error }) {
		const pending = this._hostRequests.get(id)
		if (!pending) { return }
		this._hostRequests.delete(id)
		if (error) { pending.reject(Object.assign(new Error(error.message), { name: error.name })) }
		else { pending.resolve(result) }
	}

	_decode (value) {
		if (value === null || typeof value !== 'object') { return value }
		if (ArrayBuffer.isView(value) || value instanceof ArrayBuffer || value instanceof SharedArrayBuffer || value instanceof MessagePort) { return value }
		if (Array.isArray(value)) { return value.map((item) => this._decode(item)) }
		const proto = Object.getPrototypeOf(value)
		if (proto !== Object.prototype && proto !== null) { return value }
		if (REF in value) { return this._registry.get(value[REF]) ?? null }
		const out = {}
		for (const key of Object.keys(value)) { out[key] = this._decode(value[key]) }
		return out
	}

	_create ({ cls, id, init }) {
		const object = construct(cls, this._decode(init))
		object._rid = id
		object._host = this
		this._registry.set(id, object)
		object._ready?.()
	}

	_request (type, payload) {
		switch (type) {
			case 'invoke': {
				const { target, method, args = [] } = payload
				return target[method](...args)
			}
			case 'stats': return { objects: this._registry.size }
			default: throw new Error(`unknown request '${type}'`)
		}
	}

	_apply (op) {
		const registry = this._registry
		switch (op.t) {
			case 'new': { this._create(op) } break
			case 'set': {
				const target = registry.get(op.id)
				if (target) { target[op.name] = this._decode(op.value) }
			} break
			case 'call': {
				const target = registry.get(op.id)
				if (target) { settle(target[op.name](...this._decode(op.args))) }
			} break
			case 'release': {
				const target = registry.get(op.id)
				registry.delete(op.id)
				if (target) { settle(target._dispose?.()) }
			} break
			case 'hostReply': { this._hostReply(op) } break
			case 'request': {
				Promise.resolve()
					.then(() => this._request(op.type, this._decode(op.payload)))
					.then(
						(result) => {
							if (result instanceof Transfer) { this._post({ reply: op.id, result: result.value }, result.list) }
							else { this._post({ reply: op.id, result }) }
						},
						(error) => { this._post({ reply: op.id, error: { name: error?.name, message: error?.message ?? String(error) } }) },
					)
			} break
			default: break
		}
	}

	_describe (op) {
		if (op.t === 'new') { return `new ${op.cls}` }
		const target = this._registry.get(op.id)
		return `${target?.constructor.name ?? 'object'}.${op.name}`
	}

	lookup (id) { return this._registry.get(id) }

	receive (batch) {
		for (const op of batch) {
			try { this._apply(op) }
			catch (error) { this._post({ warning: `${this._describe(op)}: ${error.message}` }) }
		}
	}
}

module.exports = { RenderHost }

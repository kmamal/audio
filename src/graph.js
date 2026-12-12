const predecessors = (node) => node._predecessors()

const stronglyConnectedComponents = (roots, edges = predecessors) => {
	const index = new Map()
	const low = new Map()
	const onStack = new Set()
	const stack = []
	const components = []
	let counter = 0

	const visit = (root) => {
		const work = [ { node: root, edges: null, position: 0 } ]
		while (work.length > 0) {
			const frame = work[work.length - 1]
			const { node } = frame
			if (frame.edges === null) {
				index.set(node, counter)
				low.set(node, counter)
				counter++
				stack.push(node)
				onStack.add(node)
				frame.edges = edges(node)
			}

			if (frame.position < frame.edges.length) {
				const next = frame.edges[frame.position++]
				if (!index.has(next)) {
					work.push({ node: next, edges: null, position: 0 })
				}
				else if (onStack.has(next)) {
					low.set(node, Math.min(low.get(node), index.get(next)))
				}
				continue
			}

			if (low.get(node) === index.get(node)) {
				const component = []
				let member
				do {
					member = stack.pop()
					onStack.delete(member)
					component.push(member)
				} while (member !== node)
				components.push(component)
			}

			work.pop()
			if (work.length > 0) {
				const parent = work[work.length - 1].node
				low.set(parent, Math.min(low.get(parent), low.get(node)))
			}
		}
	}

	for (const root of roots) {
		if (!index.has(root)) { visit(root) }
	}

	return components
}

const isCyclic = (component, edges) => component.length > 1 || edges(component[0]).includes(component[0])

const reachable = (roots) => {
	const seen = new Set(roots)
	const stack = [ ...roots ]
	while (stack.length > 0) {
		for (const node of stack.pop()._predecessors()) {
			if (seen.has(node)) { continue }
			seen.add(node)
			stack.push(node)
		}
	}
	return seen
}

const renderPlan = (strongRoots, weakRoots) => {
	const order = []
	const feedback = []
	const place = (nodes, muted) => {
		for (const node of nodes) {
			node._muted = muted
			node._inCycle = false
			order.push(node)
		}
	}

	for (const component of stronglyConnectedComponents([ ...strongRoots, ...weakRoots ])) {
		if (!isCyclic(component, predecessors)) {
			place(component, false)
			continue
		}
		const breakers = component.filter((node) => node._breaksCycles)
		if (breakers.length === 0) {
			place(component, true)
			continue
		}
		const members = new Set(component)
		const inner = (node) => node._breaksCycles ? [] : node._predecessors().filter((other) => members.has(other))
		for (const sub of stronglyConnectedComponents(component, inner)) {
			place(sub, isCyclic(sub, inner))
		}
		for (const node of breakers) { node._inCycle = true }
		feedback.push(...breakers)
	}

	const strong = reachable(strongRoots)
	const hold = (node) => strong.has(node) ? node : new WeakRef(node)
	return { order: order.map(hold), feedback: feedback.map(hold) }
}

module.exports = { stronglyConnectedComponents, renderPlan }

import { SelectTool } from './SelectTool.svelte'
import BoxSelectToolOverlay from './BoxSelectToolOverlay.svelte'

export class BoxSelectTool extends SelectTool {
	name = 'Box Select'
	overlay = BoxSelectToolOverlay

	/** @type {{ x: number, y: number, w: number, h: number } | null} */
	selectionBox = $state(null)
	isSelecting = $state(false)

	#startX = 0
	#startY = 0
	#didDrag = false

	/**
	 * @param {number} x
	 * @param {number} y
	 * @param {SVGElement?} topLevelNode
	 * @param {SVGElement?} bottomLevelNode
	 * @param {boolean} outline
	 */
	onClickStart(x, y, topLevelNode, bottomLevelNode, outline) {
		this.editorState.selectedNodes.length = 0
		this.#startX = x
		this.#startY = y
		this.#didDrag = false
		this.isSelecting = false
		this.selectionBox = { x, y, w: 0, h: 0 }
	}

	/**
	 * @override
	 * @param {number} x
	 * @param {number} y
	 */
	whileClickHeld(x, y) {
		const bx = Math.min(x, this.#startX)
		const by = Math.min(y, this.#startY)
		const threshold = 2 / this.editorState.zoom
		this.#didDrag ||= Math.abs(x - this.#startX) > threshold || Math.abs(y - this.#startY) > threshold
		this.isSelecting = this.#didDrag
		this.selectionBox = {
			x: bx,
			y: by,
			w: Math.abs(x - this.#startX),
			h: Math.abs(y - this.#startY),
		}
	}

	/**
	 * @override
	 * @param {number} x
	 * @param {number} y
	 * @param {SVGElement?} topLevelNode
	 * @param {SVGElement?} bottomLevelNode
	 * @param {boolean} outline
	 */
	onClickEnd(x, y, topLevelNode, bottomLevelNode, outline) {
		const box = this.selectionBox
		const contentGroup = this.editorState.contentGroup
		if (!box) {
			this.selectionBox = null
			return
		}

		this.editorState.selectedNodes.length = 0

		if (this.#didDrag && contentGroup) {
			const selected = new Set()
			for (const node of contentGroup.querySelectorAll('*')) {
				if (!(node instanceof SVGGeometryElement)) continue
				if (node.closest('[data-tool-overlay="true"], defs, clipPath, mask, marker, pattern, symbol')) continue
				if (this.#touchesShape(box, node, contentGroup)) {
					const selectedNode = this.getSelectableNode(node)
					if (selectedNode) selected.add(selectedNode)
				}
			}
			this.editorState.selectedNodes.push(...selected)
		} else {
			const selectedNode = this.getSelectableNode(bottomLevelNode ?? topLevelNode)
			if (selectedNode) this.editorState.selectedNodes.push(selectedNode)
		}

		this.selectionBox = null
		this.isSelecting = false
	}

	/**
	 * @param {{ x: number, y: number, w: number, h: number }} a
	 * @param {{ x: number, y: number, width: number, height: number }} b
	 */
	#intersects(a, b) {
		return (
			a.x <= b.x + b.width &&
			a.x + a.w >= b.x &&
			a.y <= b.y + b.height &&
			a.y + a.h >= b.y
		)
	}

	/**
	 * @param {{ x: number, y: number, w: number, h: number }} box
	 * @param {SVGGeometryElement} node
	 * @param {SVGGElement} contentGroup
	 */
	#touchesShape(box, node, contentGroup) {
		const style = getComputedStyle(node)
		if (style.display === 'none' || style.visibility !== 'visible') return false

		const bounds = this.getNodeBounds(node)
		const nodeMatrix = node.getCTM()
		const groupMatrix = contentGroup.getCTM()
		if (!bounds || !nodeMatrix || !groupMatrix) return false

		const matrix = groupMatrix.inverse().multiply(nodeMatrix)
		const scale = Math.sqrt(Math.abs(matrix.a * matrix.d - matrix.b * matrix.c))
		if (!scale) return false

		const pad = style.stroke === 'none' ? 0 : (parseFloat(style.strokeWidth) || 0) * scale / 2
		const padded = { x: box.x - pad, y: box.y - pad, w: box.w + pad * 2, h: box.h + pad * 2 }
		if (!this.#intersects(padded, bounds)) return false

		const length = node.getTotalLength()
		if (!length) return false

		const count = Math.min(Math.max(Math.ceil(length * scale * this.editorState.zoom / 4), 32), 2000)
		const step = length / count
		let previous = node.getPointAtLength(0)
		for (let i = 1; i <= count; i++) {
			const point = node.getPointAtLength(i * step)
			const jumped = Math.hypot(point.x - previous.x, point.y - previous.y) > step * 1.01
			const end = point.matrixTransform(matrix)
			const start = jumped ? end : previous.matrixTransform(matrix)
			if (this.#segmentTouchesBox(start, end, padded)) return true
			previous = point
		}

		if (style.fill === 'none') return false
		return node.isPointInFill(new DOMPoint(box.x, box.y).matrixTransform(matrix.inverse()))
	}

	/**
	 * @param {{ x: number, y: number }} start
	 * @param {{ x: number, y: number }} end
	 * @param {{ x: number, y: number, w: number, h: number }} box
	 */
	#segmentTouchesBox(start, end, box) {
		let enter = 0
		let exit = 1
		for (const [from, to, min, max] of [
			[start.x, end.x, box.x, box.x + box.w],
			[start.y, end.y, box.y, box.y + box.h],
		]) {
			const delta = to - from
			if (delta === 0) {
				if (from < min || from > max) return false
				continue
			}
			const a = (min - from) / delta
			const b = (max - from) / delta
			enter = Math.max(enter, Math.min(a, b))
			exit = Math.min(exit, Math.max(a, b))
			if (enter > exit) return false
		}
		return true
	}

	onToolDeactivated() {
		super.onToolDeactivated()
		this.selectionBox = null
		this.isSelecting = false
	}
}

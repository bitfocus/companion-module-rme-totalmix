import assert from 'node:assert/strict'
import test from 'node:test'
import ModuleInstance from '../dist/main.js'
import { UpdateActions } from '../dist/actions.js'
import { UpdateFeedbacks } from '../dist/feedbacks.js'
import { UpdatePresets } from '../dist/presets.js'
import { firefaceUfxII } from '../dist/model/profiles/fireface-ufx-ii.js'
import { TotalMixController } from '../dist/protocol/controller.js'
import { dbToNormalized } from '../dist/protocol/fader-curve.js'

function assertOscWrite(sent, address, value) {
	assert.equal(sent.length, 1)
	assert.equal(sent[0].address, address)
	assert.equal(sent[0].args.length, 1)
	assert.ok(Math.abs(sent[0].args[0] - value) < 1e-7)
}

function createFeedbacks() {
	const controller = new TotalMixController(async () => undefined, {
		protocolMode: 'global',
		bankSize: 48,
		syncTimeoutMs: 100,
	})
	const self = {
		config: { protocolMode: 'global' },
		profile: firefaceUfxII,
		controller,
		getChoiceChannels: () => [],
		setFeedbackDefinitions: (definitions) => (self.feedbacks = definitions),
		registerFeedbackChannel: () => undefined,
		registerFeedbackRoute: () => undefined,
		registerFeedbackOutput: () => undefined,
		registerChannelParameterFeedback: () => undefined,
	}
	UpdateFeedbacks(self)
	return {
		controller,
		value: (target, valueType) => self.feedbacks.preset_value.callback({ options: { target, valueType } }),
	}
}

function createEncoder(presetId) {
	const sent = []
	const checks = []
	const controller = new TotalMixController(async (address, ...args) => sent.push({ address, args }), {
		protocolMode: 'global',
		bankSize: 48,
		syncTimeoutMs: 100,
	})
	const self = {
		config: { protocolMode: 'global' },
		profile: firefaceUfxII,
		controller,
		faderPeekTimers: new Map(),
		markFaderAdjusted: ModuleInstance.prototype.markFaderAdjusted,
		faderAdjustedRecently: ModuleInstance.prototype.faderAdjustedRecently,
		faderHolds: new Map(),
		stopFaderHolds: ModuleInstance.prototype.stopFaderHolds,
		startFaderHold: ModuleInstance.prototype.startFaderHold,
		stopFaderHold: ModuleInstance.prototype.stopFaderHold,
		stopConnection: ModuleInstance.prototype.stopConnection,
		updateSnapshotBlink: ModuleInstance.prototype.updateSnapshotBlink,
		globalFeedbackTargets: new Map(),
		channelParameterFeedbackTargets: new Map(),
		roomEqFeedbackTargets: new Map(),
		log: () => undefined,
		getChoiceChannels: (bus) =>
			bus === 'input'
				? firefaceUfxII.inputs
				: bus === 'playback'
					? firefaceUfxII.playbacks
					: [{ index: 2, label: 'Main' }],
		setActionDefinitions: (definitions) => (self.actions = definitions),
		setFeedbackDefinitions: (definitions) => (self.feedbacks = definitions),
		setPresetDefinitions: (_structure, presets) => (self.presets = presets),
		registerFeedbackChannel: () => undefined,
		registerFeedbackRoute: () => undefined,
		registerFeedbackOutput: () => undefined,
		registerChannelParameterFeedback: () => undefined,
		runCommand: async (operation) => operation(),
		checkFeedbacks: (...ids) => checks.push(ids),
	}
	UpdateActions(self)
	UpdateFeedbacks(self)
	UpdatePresets(self)
	const preset = self.presets[presetId]
	const locals = {}

	// Companion 5.0.4 uses defaults for hidden options, without evaluating their
	// expressions or tracking variable dependencies. Model that host boundary
	// before invoking the real module callbacks and OSC controller.
	function resolveOptions(definition, supplied) {
		return Object.fromEntries(
			definition.options.map((field) => {
				if (field.isVisibleExpression === 'false') return [field.id, field.default]
				const option = supplied[field.id] ?? field.default
				if (!option || typeof option !== 'object') return [field.id, option]
				if (!option.isExpression) return [field.id, option.value]
				const match = /^\$\(local:([\w_]+)\)$/.exec(option.value)
				assert.ok(match, `Unsupported test expression: ${option.value}`)
				return [field.id, locals[match[1]]]
			}),
		)
	}
	return {
		controller,
		locals,
		sent,
		destroy: () => ModuleInstance.prototype.destroy.call(self),
		pressFader: (target) =>
			self.actions.preset_hold_fader.callback({
				controlId: presetId,
				surfaceId: 'deck',
				options: { operation: 'start', target, amount: 1 },
			}),
		checks,
		preset,
		state: (target, stateType) => self.feedbacks.preset_state.callback({ options: { target, stateType } }),
		refresh() {
			for (const variable of preset.localVariables) {
				const definition = self.feedbacks[variable.feedbackId]
				locals[variable.variableName] = definition.callback({
					options: resolveOptions(definition, variable.options),
				})
			}
			return preset.feedbacks.map((feedback) => {
				const definition = self.feedbacks[feedback.feedbackId]
				return definition.callback({ options: resolveOptions(definition, feedback.options) })
			})
		},
		async rotate(direction) {
			for (const action of preset.steps[0][`rotate_${direction}`]) {
				const definition = self.actions[action.actionId]
				await definition.callback({ options: resolveOptions(definition, action.options) })
			}
		},
		async button(set, surfaceId = 'deck') {
			for (const action of preset.steps[0][set]) {
				const definition = self.actions[action.actionId]
				await definition.callback({
					controlId: presetId,
					surfaceId,
					options: resolveOptions(definition, action.options),
				})
			}
		},
	}
}

test('Main encoder resolves its shared target and sends a fader change through Companion option handling', async () => {
	const encoder = createEncoder('main-fader-encoder')
	encoder.controller.handleMessage({ address: '/output/2/name', args: ['Main'] })
	encoder.controller.handleMessage({ address: '/output/2/faderlin', args: [dbToNormalized(-12)] })
	encoder.refresh()
	assert.equal(encoder.locals.target, 'output:2')
	await encoder.rotate('right')
	assertOscWrite(encoder.sent, '/output/2/faderlin', dbToNormalized(-11))
	assert.equal(encoder.locals.channel_name, 'Main')
	assert.equal(encoder.locals.current_volume, '-12.0 dB')
})

test('submix encoder keeps fader values distinct from channel names', async () => {
	const encoder = createEncoder('fader-encoder')
	encoder.controller.handleMessage({ address: '/input/0/name', args: ['Vocal'] })
	encoder.controller.handleMessage({ address: '/mix/in/0/2/faderlin', args: [dbToNormalized(-6)] })
	encoder.refresh()
	assert.equal(encoder.locals.channel_name, 'Vocal')
	assert.equal(encoder.locals.current_volume, '-6.0 dB')
	await encoder.rotate('left')
	assertOscWrite(encoder.sent, '/mix/in/0/2/faderlin', dbToNormalized(-7))
})

test('gain encoder resolves gain display, ring value and rotation from its shared target', async () => {
	const encoder = createEncoder('input-gain-encoder')
	encoder.controller.handleMessage({ address: '/input/0/name', args: ['AN 1'] })
	encoder.controller.handleMessage({ address: '/input/0/gain', args: [6] })
	encoder.refresh()
	assert.equal(encoder.locals.current_gain, '6.0')
	assert.equal(encoder.locals.current_gain_gauge, 0.5)
	await encoder.rotate('right')
	assert.deepEqual(encoder.sent, [{ address: '/input/0/gain', args: [6.5] }])
})

test('pan encoder preserves the pan-centered state selector and follows a changed target', async () => {
	const encoder = createEncoder('input-pan-encoder')
	encoder.controller.handleMessage({ address: '/input/0/name', args: ['AN 1'] })
	encoder.controller.handleMessage({ address: '/mix/in/0/2/balpan', args: [0] })
	encoder.controller.handleMessage({ address: '/input/0/mute', args: [1] })
	assert.deepEqual(encoder.refresh(), [true])
	assert.equal(encoder.locals.current_pan, 0)
	assert.equal(encoder.locals.current_pan_display, 'C')
	const target = encoder.preset.localVariables.find((variable) => variable.variableName === 'target')
	target.options.inputSource = 1
	encoder.controller.handleMessage({ address: '/mix/in/1/2/balpan', args: [0] })
	encoder.refresh()
	await encoder.rotate('right')
	assertOscWrite(encoder.sent, '/mix/in/1/2/balpan', 0.05)
})

test('preset_value exposes normalized fader and stereo levels for a submix target', () => {
	const { controller, value } = createFeedbacks()
	controller.handleMessage({ address: '/input/14/stereo', args: [1] })
	controller.handleMessage({ address: '/mix/in/14/2/faderlin', args: [dbToNormalized(-6)] })
	controller.handleMessage({ address: '/level/in/14', args: [-12] })
	controller.handleMessage({ address: '/level/in/15', args: [-30] })
	assert.ok(Math.abs(value('input:14:2', 'fader_normalized') - dbToNormalized(-6)) < 1e-9)
	assert.ok(Math.abs(value('input:14:2', 'level_left') - dbToNormalized(-12)) < 1e-9)
	assert.ok(Math.abs(value('input:14:2', 'level_right') - dbToNormalized(-30)) < 1e-9)
})

test('preset_value levels are 0 before data and mirror left on mono channels', () => {
	const { controller, value } = createFeedbacks()
	assert.equal(value('input:0:2', 'level_left'), 0)
	assert.equal(value('input:0:2', 'fader_normalized'), 0)
	controller.handleMessage({ address: '/level/in/0', args: [-20] })
	controller.handleMessage({ address: '/level/in/1', args: [-50] })
	assert.ok(value('input:0:2', 'level_left') > 0)
	assert.equal(value('input:0:2', 'level_right'), value('input:0:2', 'level_left'))
})

test('preset_value level_db shows the louder side of a stereo pair as dB text', () => {
	const { controller, value } = createFeedbacks()
	assert.equal(value('input:14:2', 'level_db'), '')
	controller.handleMessage({ address: '/input/14/stereo', args: [1] })
	controller.handleMessage({ address: '/level/in/14', args: [-30] })
	controller.handleMessage({ address: '/level/in/15', args: [-12.34] })
	assert.equal(value('input:14:2', 'level_db'), '-12.3 dB')
	controller.handleMessage({ address: '/level/in/14', args: [-90] })
	controller.handleMessage({ address: '/level/in/15', args: [-90] })
	assert.equal(value('input:14:2', 'level_db'), '-∞ dB')
})

test('preset_value reads output targets from the output channel', () => {
	const { controller, value } = createFeedbacks()
	controller.handleMessage({ address: '/output/2/faderlin', args: [dbToNormalized(-10)] })
	controller.handleMessage({ address: '/level/out/2', args: [-8] })
	assert.ok(Math.abs(value('output:2', 'fader_normalized') - dbToNormalized(-10)) < 1e-9)
	assert.ok(Math.abs(value('output:2', 'level_left') - dbToNormalized(-8)) < 1e-9)
})

test('VU encoder resolves meters and fader line from its shared target and rotates like the fader encoder', async () => {
	const encoder = createEncoder('fader-vu-encoder')
	encoder.controller.handleMessage({ address: '/input/0/name', args: ['Vocal'] })
	encoder.controller.handleMessage({ address: '/mix/in/0/2/faderlin', args: [dbToNormalized(-6)] })
	encoder.controller.handleMessage({ address: '/level/in/0', args: [-12] })
	encoder.refresh()
	assert.equal(encoder.locals.channel_name, 'Vocal')
	assert.equal(encoder.locals.current_volume, '-6.0 dB')
	assert.ok(Math.abs(encoder.locals.fader_pos - dbToNormalized(-6)) < 1e-9)
	assert.ok(Math.abs(encoder.locals.level_l - dbToNormalized(-12)) < 1e-9)
	assert.equal(encoder.locals.level_r, encoder.locals.level_l)
	assert.equal(encoder.locals.current_level, '-12.0 dB')
	await encoder.rotate('left')
	assertOscWrite(encoder.sent, '/mix/in/0/2/faderlin', dbToNormalized(-7))
	const gauges = encoder.preset.elements.filter((element) => element.type === 'gauge')
	assert.deepEqual(
		gauges.map((element) => element.id),
		['vu-left', 'vu-right', 'vu-fader-outline', 'vu-fader'],
	)
	// A wider dark marker keeps the light fader line legible over the bars.
	const [outline, line] = gauges.slice(2)
	assert.equal(outline.markerColor, 0x141b1f)
	assert.equal(line.markerColor, 0x91b1c1)
	assert.ok(outline.markerWidth > line.markerWidth)
	assert.deepEqual([outline.y, outline.height, outline.value], [line.y, line.height, line.value])
})

test('VU encoder uses the standard preset palette and cyan mute state', () => {
	const encoder = createEncoder('fader-vu-encoder')
	const background = encoder.preset.elements.find((element) => element.id === 'background')
	assert.equal(background.color, 0x141b1f)
	const text = Object.fromEntries(
		encoder.preset.elements.filter((element) => element.type === 'text').map((element) => [element.id, element]),
	)
	assert.deepEqual(Object.keys(text).sort(), ['label', 'level', 'muted', 'muted-value', 'value'])
	// While muted, a dial step briefly swaps MUTED for the fader value: same place and size.
	const peek = text['muted-value']
	assert.equal(peek.text, '$(local:current_volume)')
	assert.equal(peek.enabled, false)
	assert.equal(peek.color, 0x91b1c1)
	for (const key of ['x', 'y', 'width', 'height', 'fontsize', 'halign']) assert.equal(peek[key], text.muted[key], key)
	const adjusted = encoder.preset.feedbacks[1]
	assert.equal(adjusted.feedbackId, 'preset_state')
	assert.equal(adjusted.options.stateType, 'muted_fader_adjusted')
	assert.deepEqual(
		adjusted.styleOverrides.map((override) => [override.elementId, override.elementProperty, override.override.value]),
		[
			['muted', 'enabled', false],
			['muted-value', 'enabled', true],
		],
	)
	assert.equal(text.label.text, '$(local:channel_name)')
	assert.equal(text.value.text, '$(local:current_volume)')
	assert.equal(text.level.text, '$(local:current_level)')
	assert.equal(text.muted.text, 'MUTED')
	// Bottom row: live level on the left, fader dB (or MUTED) on the right.
	assert.equal(text.level.halign, 'left')
	assert.equal(text.value.halign, 'right')
	// MUTED replaces the whole bottom row, centred.
	assert.deepEqual([text.muted.x, text.muted.width, text.muted.halign], [0, 100, 'center'])
	assert.equal(text.level.y, text.value.y)
	assert.equal(text.level.color, 0x91b1c1)
	// Channel name uses the larger standard size; bottom-row values stay compact. fontsize is % of element height.
	const effectiveSize = (element) => Math.round((element.fontsize * element.height) / 100)
	assert.equal(effectiveSize(text.label), 25)
	assert.equal(effectiveSize(text.value), 20)
	assert.equal(text.label.color, 0x91b1c1)
	assert.equal(text.value.color, 0x91b1c1)
	assert.equal(text.muted.color, 0x00cdd7)
	assert.equal(text.muted.enabled, false)
	const [mute] = encoder.preset.feedbacks
	assert.equal(mute.options.stateType, 'mute')
	assert.deepEqual(
		mute.styleOverrides.map((override) => [override.elementId, override.elementProperty, override.override.value]),
		[
			['value', 'enabled', false],
			['level', 'enabled', false],
			['muted', 'enabled', true],
			['vu-left', 'opacity', 40],
			['vu-right', 'opacity', 40],
			['background', 'color', 0x004148],
		],
	)
})

function mockPeekClock(t) {
	t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: Date.now() })
}

test('muted_fader_adjusted is true only while muted within 700 ms of a dial step', async (t) => {
	mockPeekClock(t)
	const encoder = createEncoder('fader-vu-encoder')
	// A known fader value lets the dial step write immediately instead of syncing first.
	encoder.controller.handleMessage({ address: '/mix/in/0/2/faderlin', args: [dbToNormalized(-10)] })
	encoder.controller.handleMessage({ address: '/input/0/mute', args: [1] })
	encoder.refresh()
	assert.equal(encoder.state('input:0:2', 'muted_fader_adjusted'), false)
	await encoder.rotate('right')
	assert.equal(encoder.state('input:0:2', 'muted_fader_adjusted'), true)
	// Through the preset's own feedbacks and local target binding: [mute, muted_fader_adjusted].
	assert.deepEqual(encoder.refresh(), [true, true])
	t.mock.timers.tick(699)
	assert.equal(encoder.state('input:0:2', 'muted_fader_adjusted'), true)
	assert.equal(encoder.checks.length, 0)
	t.mock.timers.tick(1)
	assert.equal(encoder.state('input:0:2', 'muted_fader_adjusted'), false)
	assert.deepEqual(encoder.checks, [['preset_state']])
})

test('rapid dial turns keep the muted fader value visible until 700 ms after the last step', async (t) => {
	mockPeekClock(t)
	const encoder = createEncoder('fader-vu-encoder')
	// A known fader value lets the dial step write immediately instead of syncing first.
	encoder.controller.handleMessage({ address: '/mix/in/0/2/faderlin', args: [dbToNormalized(-10)] })
	encoder.controller.handleMessage({ address: '/input/0/mute', args: [1] })
	encoder.refresh()
	await encoder.rotate('right')
	t.mock.timers.tick(500)
	await encoder.rotate('right')
	t.mock.timers.tick(500)
	assert.equal(encoder.state('input:0:2', 'muted_fader_adjusted'), true)
	assert.deepEqual(encoder.checks, [])
	t.mock.timers.tick(200)
	assert.equal(encoder.state('input:0:2', 'muted_fader_adjusted'), false)
	assert.deepEqual(encoder.checks, [['preset_state']])
})

test('destroy clears pending fader peeks for the connection', async (t) => {
	mockPeekClock(t)
	const encoder = createEncoder('fader-vu-encoder')
	encoder.controller.handleMessage({ address: '/mix/in/0/2/faderlin', args: [dbToNormalized(-10)] })
	encoder.controller.handleMessage({ address: '/input/0/mute', args: [1] })
	encoder.refresh()
	await encoder.rotate('right')
	assert.equal(encoder.state('input:0:2', 'muted_fader_adjusted'), true)
	await encoder.destroy()
	assert.equal(encoder.state('input:0:2', 'muted_fader_adjusted'), false)
	t.mock.timers.tick(700)
	assert.deepEqual(encoder.checks, [])
})

test('unmuted dial turns never report muted_fader_adjusted', async (t) => {
	mockPeekClock(t)
	const encoder = createEncoder('fader-vu-encoder')
	// A known fader value lets the dial step write immediately instead of syncing first.
	encoder.controller.handleMessage({ address: '/mix/in/0/2/faderlin', args: [dbToNormalized(-10)] })
	encoder.refresh()
	await encoder.rotate('right')
	assert.equal(encoder.state('input:0:2', 'muted_fader_adjusted'), false)
})

test('a dial step on one target does not affect another muted target', async (t) => {
	mockPeekClock(t)
	const encoder = createEncoder('fader-vu-encoder')
	// A known fader value lets the dial step write immediately instead of syncing first.
	encoder.controller.handleMessage({ address: '/mix/in/0/2/faderlin', args: [dbToNormalized(-10)] })
	encoder.controller.handleMessage({ address: '/input/1/mute', args: [1] })
	encoder.refresh()
	await encoder.rotate('right')
	assert.equal(encoder.state('input:1:2', 'muted_fader_adjusted'), false)
})

test('fader dB follows a TotalMix-side linear fader change after a dial step', async () => {
	const encoder = createEncoder('fader-vu-encoder')
	encoder.controller.handleMessage({ address: '/mix/in/0/2/faderlin', args: [dbToNormalized(-10)] })
	encoder.refresh()
	await encoder.rotate('right')
	encoder.refresh()
	assert.equal(encoder.locals.current_volume, '-9.0 dB')
	// TotalMix with "Send faders in linear scale" reports a mouse move only as faderlin.
	encoder.controller.handleMessage({ address: '/mix/in/0/2/faderlin', args: [dbToNormalized(-20)] })
	encoder.refresh()
	assert.equal(encoder.locals.current_volume, '-20.0 dB')
})

test('output fader dB follows a TotalMix-side linear fader change after a write', async () => {
	const encoder = createEncoder('main-fader-encoder')
	encoder.controller.handleMessage({ address: '/output/2/faderlin', args: [dbToNormalized(-10)] })
	encoder.refresh()
	await encoder.rotate('right')
	encoder.controller.handleMessage({ address: '/output/2/faderlin', args: [dbToNormalized(-20)] })
	encoder.refresh()
	assert.equal(encoder.locals.current_volume, '-20.0 dB')
})

const buttonFaders = {
	'fader-button-vertical-top': { orientation: 'vertical', range: [0.5, 1], step: 1 },
	'fader-button-vertical-bottom': { orientation: 'vertical', range: [0, 0.5], step: -1 },
	'fader-button-horizontal-left': { orientation: 'horizontal', range: [0, 0.5], step: -1 },
	'fader-button-horizontal-right': { orientation: 'horizontal', range: [0.5, 1], step: 1 },
}
const element = (preset, id) => preset.elements.find((item) => item.id === id)

test('button fader halves split the meter range at 0.5 and meet at the seam', () => {
	for (const [id, expected] of Object.entries(buttonFaders)) {
		const { preset } = createEncoder(id)
		for (const gaugeId of ['vu-left', 'vu-right', 'vu-fader-outline', 'vu-fader']) {
			const gauge = element(preset, gaugeId)
			assert.equal(gauge.type, 'gauge', `${id} ${gaugeId}`)
			assert.deepEqual([gauge.min, gauge.max], expected.range, `${id} ${gaugeId}`)
			assert.equal(gauge.orientation, expected.orientation, `${id} ${gaugeId}`)
		}
		for (const markerId of ['vu-fader-outline', 'vu-fader']) {
			assert.deepEqual(
				element(preset, markerId).markerEnabled,
				{
					isExpression: true,
					value: expected.range[0] === 0.5 ? '$(local:fader_pos) >= 0.5' : '$(local:fader_pos) < 0.5',
				},
				`${id} ${markerId}`,
			)
		}
	}
	const bar = (id) => element(createEncoder(id).preset, 'vu-left')
	const [top, bottom] = [bar('fader-button-vertical-top'), bar('fader-button-vertical-bottom')]
	assert.equal(top.height, bottom.height)
	assert.equal(top.y + top.height, 100)
	assert.equal(bottom.y, 0)
	const [left, right] = [bar('fader-button-horizontal-left'), bar('fader-button-horizontal-right')]
	assert.equal(left.width, right.width)
	assert.equal(left.x + left.width, 100)
	assert.equal(right.x, 0)
})

test('meter fills stay green up to the warning range on the dial and both button halves', () => {
	for (const id of ['fader-vu-encoder', ...Object.keys(buttonFaders)]) {
		const { preset } = createEncoder(id)
		for (const gaugeId of ['vu-left', 'vu-right']) {
			assert.deepEqual(
				element(preset, gaugeId).stops,
				[
					{ value: 0, color: 0x28c850, gradient: false },
					{ value: dbToNormalized(-12), color: 0xf0d228, gradient: false },
					{ value: dbToNormalized(-1), color: 0xff391f, gradient: false },
				],
				id,
			)
		}
	}
})

test('button fader taps send exactly one ±1 dB step', async (t) => {
	mockPeekClock(t)
	for (const [id, expected] of Object.entries(buttonFaders)) {
		const encoder = createEncoder(id)
		encoder.controller.handleMessage({ address: '/mix/in/0/2/faderlin', args: [dbToNormalized(-10)] })
		encoder.refresh()
		await encoder.button('down')
		await encoder.button('up')
		t.mock.timers.tick(1000)
		await new Promise(setImmediate)
		assertOscWrite(encoder.sent, '/mix/in/0/2/faderlin', dbToNormalized(-10 + expected.step))
		assert.deepEqual(Object.keys(encoder.preset.steps[0]).sort(), ['down', 'up'], id)
	}
})

test('holding a button fader repeats after 400 ms and release stops the matching surface', async (t) => {
	mockPeekClock(t)
	const encoder = createEncoder('fader-button-vertical-top')
	encoder.controller.handleMessage({ address: '/mix/in/0/2/faderlin', args: [dbToNormalized(-10)] })
	encoder.refresh()
	await encoder.button('down')
	t.mock.timers.tick(399)
	assert.equal(encoder.sent.length, 1)
	await encoder.button('up', 'other-deck')
	t.mock.timers.tick(1)
	await new Promise(setImmediate)
	assert.equal(encoder.sent.length, 2)
	t.mock.timers.tick(150)
	await new Promise(setImmediate)
	assert.equal(encoder.sent.length, 3)
	await encoder.button('up')
	t.mock.timers.tick(3000)
	await new Promise(setImmediate)
	assert.equal(encoder.sent.length, 3)
	assertOscWrite([encoder.sent.at(-1)], '/mix/in/0/2/faderlin', dbToNormalized(-7))
})

test('a button repeats for both fader targets and one release stops both', async (t) => {
	mockPeekClock(t)
	const encoder = createEncoder('fader-button-vertical-top')
	const addresses = ['/mix/in/0/2/faderlin', '/mix/in/1/2/faderlin']
	for (const address of addresses) encoder.controller.handleMessage({ address, args: [dbToNormalized(-10)] })
	await encoder.pressFader('input:0:2')
	await encoder.pressFader('input:1:2')
	t.mock.timers.tick(400)
	await new Promise(setImmediate)
	for (const address of addresses) {
		const writes = encoder.sent.filter((message) => message.address === address)
		assert.equal(writes.length, 2)
		assertOscWrite([writes.at(-1)], address, dbToNormalized(-8))
	}
	await encoder.button('up')
	t.mock.timers.tick(3000)
	await new Promise(setImmediate)
	assert.equal(encoder.sent.length, 4)
})

test('the fader repeat expires if a release never arrives', async (t) => {
	mockPeekClock(t)
	const encoder = createEncoder('fader-button-vertical-top')
	encoder.controller.handleMessage({ address: '/mix/in/0/2/faderlin', args: [dbToNormalized(-10)] })
	encoder.refresh()
	await encoder.button('down')
	t.mock.timers.tick(3000)
	await new Promise(setImmediate)
	assert.equal(encoder.sent.length, 1)
})

test('button fader keys split name, fader dB and level dB between the two keys', () => {
	const texts = {
		'fader-button-vertical-top': { label: '$(local:channel_name)', value: '$(local:current_volume)' },
		'fader-button-vertical-bottom': { label: '$(local:current_level)' },
		'fader-button-horizontal-left': { label: '$(local:channel_name)', level: '$(local:current_level)' },
		'fader-button-horizontal-right': { label: '$(local:current_volume)' },
	}
	for (const [id, expected] of Object.entries(texts)) {
		const { preset } = createEncoder(id)
		assert.equal(element(preset, 'background').color, 0x141b1f, id)
		for (const [textId, text] of Object.entries(expected)) {
			const item = element(preset, textId)
			assert.equal(item.text, text, `${id} ${textId}`)
			assert.equal(item.color, 0x91b1c1)
			assert.equal(Math.round((item.fontsize * item.height) / 100), 20, `${id} ${textId}`)
			assert.equal(item.fontsizeAllowShrink, false)
		}
	}
})

test('button fader keys show mute like the dial: dimmed bars with a cyan mute state, MUTED in the bottom row of the lower/right key', () => {
	// MUTED sits in the bottom row (y 72, h 22): the vertical bottom key's level slot, the horizontal right key's empty row.
	const muteLayout = {
		'fader-button-vertical-top': { hide: ['value'] },
		'fader-button-vertical-bottom': { hide: ['label'], slot: true },
		'fader-button-horizontal-left': { hide: ['level'] },
		'fader-button-horizontal-right': { hide: ['label'], slot: true },
	}
	for (const [id, expected] of Object.entries(muteLayout)) {
		const { preset } = createEncoder(id)
		const [mute, adjusted] = preset.feedbacks
		assert.equal(mute.options.stateType, 'mute', id)
		const overrides = mute.styleOverrides.map((item) => [item.elementId, item.elementProperty, item.override.value])
		assert.deepEqual(
			overrides,
			[
				['vu-left', 'opacity', 40],
				['vu-right', 'opacity', 40],
				['background', 'color', 0x004148],
				...expected.hide.map((textId) => [textId, 'enabled', false]),
				...(expected.slot ? [['muted', 'enabled', true]] : []),
			],
			id,
		)
		if (!expected.slot) {
			assert.equal(adjusted, undefined, id)
			continue
		}
		const muted = element(preset, 'muted')
		const peek = element(preset, 'muted-value')
		assert.deepEqual([muted.text, muted.color, muted.enabled], ['MUTED', 0x00cdd7, false], id)
		assert.deepEqual([peek.text, peek.color, peek.enabled], ['$(local:current_volume)', 0x91b1c1, false], id)
		for (const item of [muted, peek]) {
			assert.deepEqual([item.x, item.y, item.width, item.height], [0, 72, 100, 22], id)
			assert.equal(Math.round((item.fontsize * item.height) / 100), 20, id)
		}
		assert.equal(adjusted.options.stateType, 'muted_fader_adjusted')
		assert.deepEqual(
			adjusted.styleOverrides.map((item) => [item.elementId, item.elementProperty, item.override.value]),
			[
				['muted', 'enabled', false],
				['muted-value', 'enabled', true],
			],
		)
	}
})

test('button fader texts keep clear of the key edge and of the bars', () => {
	const bottomOf = (item) => item.y + item.height
	// Level dB rows leave a bottom margin so the value is not cut by the key edge.
	assert.ok(bottomOf(element(createEncoder('fader-button-vertical-bottom').preset, 'label')) <= 95)
	assert.ok(bottomOf(element(createEncoder('fader-button-horizontal-left').preset, 'level')) <= 95)
	// Vertical top: a gap between the fader dB row and the bars below it.
	const top = createEncoder('fader-button-vertical-top').preset
	assert.ok(element(top, 'vu-left').y - bottomOf(element(top, 'value')) >= 4)
	// Horizontal left: the level row sits below the fader marker box.
	const left = createEncoder('fader-button-horizontal-left').preset
	assert.ok(element(left, 'level').y >= bottomOf(element(left, 'vu-fader')))
})

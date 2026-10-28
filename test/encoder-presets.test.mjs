import assert from 'node:assert/strict'
import test from 'node:test'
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
	const controller = new TotalMixController(async (address, ...args) => sent.push({ address, args }), {
		protocolMode: 'global',
		bankSize: 48,
		syncTimeoutMs: 100,
	})
	const self = {
		config: { protocolMode: 'global' },
		profile: firefaceUfxII,
		controller,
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
		preset,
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
	await encoder.rotate('left')
	assertOscWrite(encoder.sent, '/mix/in/0/2/faderlin', dbToNormalized(-7))
	const gauges = encoder.preset.elements.filter((element) => element.type === 'gauge').map((element) => element.id)
	assert.deepEqual(gauges, ['vu-left', 'vu-right', 'vu-fader'])
})

test('VU encoder has a transparent background and shows MUTED in red without changing the background', () => {
	const encoder = createEncoder('fader-vu-encoder')
	const background = encoder.preset.elements.find((element) => element.id === 'background')
	assert.equal(background.opacity, 0)
	const text = Object.fromEntries(
		encoder.preset.elements.filter((element) => element.type === 'text').map((element) => [element.id, element]),
	)
	assert.deepEqual(Object.keys(text).sort(), ['label', 'muted', 'value'])
	assert.equal(text.label.text, '$(local:channel_name)')
	assert.equal(text.value.text, '$(local:current_volume)')
	assert.equal(text.muted.text, 'MUTED')
	for (const element of Object.values(text)) assert.equal(element.outlineColor, 0x000000)
	assert.equal(text.label.color, 0xffffff)
	assert.equal(text.value.color, 0xffffff)
	assert.equal(text.muted.color, 0xff391f)
	assert.equal(text.muted.enabled, false)
	const [mute] = encoder.preset.feedbacks
	assert.equal(mute.options.stateType, 'mute')
	assert.deepEqual(
		mute.styleOverrides.map((override) => [override.elementId, override.elementProperty, override.override.value]),
		[
			['value', 'enabled', false],
			['muted', 'enabled', true],
		],
	)
})

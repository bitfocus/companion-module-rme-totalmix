import {
	ButtonGraphicsDecorationType,
	combineRgb,
	type CompanionLayeredButtonPresetDefinition,
	type CompanionPresetDefinitions,
	type CompanionPresetSection,
	type CompanionSimplePresetDefinition,
	type SomePresetActionEntry,
	type SomePresetLayeredFeedbackEntry,
	type SomePresetSimpleFeedbackEntry,
} from '@companion-module/base'
import type ModuleInstance from './main.js'
import type { ModuleSchema } from './main.js'
import { dbToNormalized } from './protocol/fader-curve.js'

const white = combineRgb(255, 255, 255)
const black = combineRgb(0, 0, 0)
const tmDark = combineRgb(20, 27, 31)
const tmText = combineRgb(145, 177, 193)
const tmCyan = combineRgb(0, 205, 215)
const tmCyanDark = combineRgb(0, 65, 72)
const tmOrange = combineRgb(235, 132, 70)
const tmOrangeDark = combineRgb(91, 47, 23)
const tmRed = combineRgb(255, 57, 31)
const tmRedDark = combineRgb(96, 17, 12)
const tmBlue = combineRgb(52, 92, 115)
const vuGreen = combineRgb(40, 200, 80)
const vuYellow = combineRgb(240, 210, 40)
const vuBlue = combineRgb(40, 140, 255)
const simpleFontSize = '14'
const layeredFontSize = 25
const gaugeFontSize = 20

type PresetAction = SomePresetActionEntry<ModuleSchema>
type PresetFeedback = SomePresetSimpleFeedbackEntry<ModuleSchema>
type LayeredPreset = CompanionLayeredButtonPresetDefinition<ModuleSchema>
type LayeredFeedback = SomePresetLayeredFeedbackEntry<ModuleSchema>

function fixedValue<T extends string | number | boolean>(value: T): { isExpression: false; value: T } {
	return { isExpression: false, value }
}

const localTarget = { isExpression: true as const, value: '$(local:target)' }
const localTargetBinding = { target: localTarget }

function levelRingGauge(id: string, name: string, variableName: string): LayeredPreset['elements'][number] {
	return {
		id,
		name,
		type: 'gauge',
		enabled: true,
		x: 0,
		y: 3,
		width: 100,
		height: 100,
		value: { isExpression: true, value: `$(local:${variableName})` },
		min: 0,
		max: 1,
		origin: 0,
		symmetric: false,
		orientation: 'ring',
		reverse: false,
		trackWidth: 100,
		startAngle: 230,
		endAngle: 130,
		ringWidth: 15,
		roundedEnds: true,
		fillEnabled: true,
		multiColour: false,
		stops: [{ value: 0, color: tmOrange, gradient: false }],
		markerEnabled: false,
		trackStyle: 'transparent',
		trackAmount: 0,
	}
}

// Values are 0–1 on TotalMix's fader curve, so a meter reaching the fader line means level equals fader dB.
// Two-key faders give each key half of the 0–1 range (min/max) so the halves read as one meter.
type VuBounds = {
	x: number
	y: number
	width: number
	height: number
	orientation?: 'horizontal' | 'vertical'
	min?: number
	max?: number
}
function vuGauge(
	id: string,
	name: string,
	bounds: VuBounds,
	variableName: string,
	marker: boolean,
	markerColor = vuBlue,
	markerWidth = 3,
) {
	const { orientation = 'horizontal', min = 0, max = 1, ...box } = bounds
	return {
		id,
		name,
		type: 'gauge',
		enabled: true,
		...box,
		value: { isExpression: true, value: `$(local:${variableName})` },
		min,
		max,
		origin: min,
		symmetric: false,
		orientation,
		reverse: false,
		fillEnabled: !marker,
		multiColour: !marker,
		stops: [
			{ value: 0, color: vuGreen, gradient: true },
			{ value: dbToNormalized(-18), color: vuYellow, gradient: true },
			{ value: dbToNormalized(-3), color: tmRed, gradient: true },
		],
		markerEnabled: marker,
		markerColor,
		markerWidth,
		trackStyle: marker ? 'transparent' : 'dimmed',
		trackAmount: marker ? 0 : 25,
	} satisfies LayeredPreset['elements'][number]
}

function layeredStateFeedback(
	feedbackId:
		| 'mute_state'
		| 'autoset_state'
		| 'preset_state'
		| 'channel_option_state'
		| 'control_room_state'
		| 'durec_recording'
		| 'durec_playing',
	options: Record<string, unknown>,
	background: number,
	foreground: number,
	text?: string,
): LayeredFeedback {
	return {
		feedbackId,
		options,
		styleOverrides: [
			{ elementId: 'background', elementProperty: 'color', override: fixedValue(background) },
			{ elementId: 'label', elementProperty: 'color', override: fixedValue(foreground) },
			...(text ? [{ elementId: 'label', elementProperty: 'text', override: fixedValue(text) }] : []),
		],
	} as LayeredFeedback
}

function simpleButton(
	name: string,
	text: string,
	actions: PresetAction[],
	feedbacks: PresetFeedback[] = [],
	keywords: string[] = [],
	upActions: PresetAction[] = [],
): CompanionSimplePresetDefinition<ModuleSchema> {
	return {
		type: 'simple',
		name,
		keywords,
		style: { text, size: simpleFontSize, color: tmText, bgcolor: tmDark, show_topbar: false },
		steps: [{ down: actions, up: upActions }],
		feedbacks,
	}
}

function layeredButton(
	name: string,
	text: string,
	down: PresetAction[] = [],
	localVariables: LayeredPreset['localVariables'] = [],
	feedbacks: LayeredPreset['feedbacks'] = [],
	keywords: string[] = [],
): LayeredPreset {
	return {
		type: 'layered',
		name,
		keywords,
		canvas: { decoration: ButtonGraphicsDecorationType.None },
		elements: [
			{ id: 'background', type: 'box', x: 0, y: 0, width: 100, height: 100, color: tmDark },
			{
				id: 'label',
				type: 'text',
				x: 0,
				y: 0,
				width: 100,
				height: 100,
				text,
				fontsize: layeredFontSize,
				fontsizeAllowShrink: false,
				color: tmText,
				halign: 'center',
				valign: 'center',
			},
		],
		steps: [{ down, up: [] }],
		localVariables,
		feedbacks,
	}
}

function encoder(
	name: string,
	text: string,
	rotateLeft: PresetAction[],
	rotateRight: PresetAction[],
	down: PresetAction[] = [],
	localVariables: LayeredPreset['localVariables'] = [],
	feedbacks: LayeredPreset['feedbacks'] = [],
	keywords: string[] = [],
	extraElements: LayeredPreset['elements'] = [],
	fontSizeOverride?: number,
): LayeredPreset {
	const fontSize =
		fontSizeOverride ??
		(extraElements.some((element) => 'type' in element && element.type === 'gauge') ? gaugeFontSize : layeredFontSize)
	return {
		type: 'layered',
		name,
		keywords: [...keywords, 'encoder', 'dial', 'rotate', 'Stream Deck Plus'],
		canvas: { decoration: ButtonGraphicsDecorationType.None },
		elements: [
			{ id: 'background', type: 'box', x: 0, y: 0, width: 100, height: 100, color: tmDark },
			...extraElements,
			{
				id: 'label',
				type: 'text',
				x: 0,
				y: 0,
				width: 100,
				height: 100,
				text,
				fontsize: fontSize,
				fontsizeAllowShrink: false,
				color: tmText,
				halign: 'center',
				valign: 'center',
			},
		],
		steps: [{ down, up: [], rotate_left: rotateLeft, rotate_right: rotateRight }],
		localVariables,
		feedbacks,
	}
}

export function UpdatePresets(self: ModuleInstance): void {
	const capabilities = self.capabilities ?? self.profile.capabilities
	const inputs = self.getChoiceChannels('input')
	const playbacks = self.getChoiceChannels('playback')
	const outputs = self.getChoiceChannels('output')
	const input = inputs[0]?.index ?? 0
	const playback = playbacks[0]?.index ?? 0
	const output = outputs[0]?.index ?? 0
	const mainOutput = outputs.find((channel) => channel.label.trim().toLowerCase() === 'main')?.index ?? output
	const globalOsc = self.config?.protocolMode === 'global'
	const baseInputTarget = {
		row: 'input' as const,
		inputSource: input,
		playbackSource: playback,
		destination: output,
		output,
	}
	const presets: CompanionPresetDefinitions<ModuleSchema> = {}
	const encoders: string[] = []
	const channels: string[] = []
	const controlRoom: string[] = []
	const sessions: string[] = []
	const duRec: string[] = []

	presets['fader-encoder'] = encoder(
		'Fader',
		'$(local:channel_name)\n$(local:current_volume)',
		[{ actionId: 'preset_adjust_fader', options: { ...localTargetBinding, unit: 'db', amount: -1 } }],
		[{ actionId: 'preset_adjust_fader', options: { ...localTargetBinding, unit: 'db', amount: 1 } }],
		[
			{
				actionId: 'preset_set_mute',
				options: { ...localTargetBinding, operation: 'toggle' },
			},
		],
		[
			{
				variableType: 'feedback',
				variableName: 'target',
				headline: 'Target',
				feedbackId: 'mixer_target',
				options: baseInputTarget,
			},
			{
				variableType: 'feedback',
				variableName: 'channel_name',
				feedbackId: 'preset_value',
				options: { ...localTargetBinding, valueType: 'channel_name' },
			},
			{
				variableType: 'feedback',
				variableName: 'current_volume',
				feedbackId: 'preset_value',
				options: { ...localTargetBinding, valueType: 'fader_db' },
			},
		],
		[
			layeredStateFeedback(
				'preset_state',
				{ ...localTargetBinding, stateType: 'mute' },
				tmCyanDark,
				tmCyan,
				'$(local:channel_name)\nMUTED',
			),
		],
		['input', 'playback', 'output', 'submix', 'fader', 'volume', 'level', 'mute'],
		[],
		gaugeFontSize,
	)
	const faderVu = encoder(
		'Fader + VU meter',
		'$(local:channel_name)',
		[{ actionId: 'preset_adjust_fader', options: { ...localTargetBinding, unit: 'db', amount: -1 } }],
		[{ actionId: 'preset_adjust_fader', options: { ...localTargetBinding, unit: 'db', amount: 1 } }],
		[{ actionId: 'preset_set_mute', options: { ...localTargetBinding, operation: 'toggle' } }],
		[
			{
				variableType: 'feedback',
				variableName: 'target',
				headline: 'Target',
				feedbackId: 'mixer_target',
				options: baseInputTarget,
			},
			{
				variableType: 'feedback',
				variableName: 'channel_name',
				feedbackId: 'preset_value',
				options: { ...localTargetBinding, valueType: 'channel_name_gauge' },
			},
			{
				variableType: 'feedback',
				variableName: 'current_volume',
				feedbackId: 'preset_value',
				options: { ...localTargetBinding, valueType: 'fader_db' },
			},
			{
				variableType: 'feedback',
				variableName: 'fader_pos',
				feedbackId: 'preset_value',
				options: { ...localTargetBinding, valueType: 'fader_normalized' },
			},
			{
				variableType: 'feedback',
				variableName: 'level_l',
				feedbackId: 'preset_value',
				options: { ...localTargetBinding, valueType: 'level_left' },
			},
			{
				variableType: 'feedback',
				variableName: 'level_r',
				feedbackId: 'preset_value',
				options: { ...localTargetBinding, valueType: 'level_right' },
			},
			{
				variableType: 'feedback',
				variableName: 'current_level',
				feedbackId: 'preset_value',
				options: { ...localTargetBinding, valueType: 'level_db' },
			},
		],
		[
			{
				feedbackId: 'preset_state',
				options: { ...localTargetBinding, stateType: 'mute' },
				styleOverrides: [
					{ elementId: 'value', elementProperty: 'enabled', override: fixedValue(false) },
					{ elementId: 'level', elementProperty: 'enabled', override: fixedValue(false) },
					{ elementId: 'muted', elementProperty: 'enabled', override: fixedValue(true) },
					// Faded, red-hatched bars read as "silenced" while the fader line stays fully visible.
					{ elementId: 'vu-left', elementProperty: 'opacity', override: fixedValue(40) },
					{ elementId: 'vu-right', elementProperty: 'opacity', override: fixedValue(40) },
					{ elementId: 'mute-hatch', elementProperty: 'enabled', override: fixedValue(true) },
				],
			},
			// After the mute feedback so it wins: a dial step while muted briefly shows the fader value instead of MUTED.
			{
				feedbackId: 'preset_state',
				options: { ...localTargetBinding, stateType: 'muted_fader_adjusted' },
				styleOverrides: [
					{ elementId: 'muted', elementProperty: 'enabled', override: fixedValue(false) },
					{ elementId: 'muted-value', elementProperty: 'enabled', override: fixedValue(true) },
				],
			},
		],
		['input', 'playback', 'output', 'submix', 'fader', 'volume', 'level', 'mute', 'vu', 'meter'],
		[
			vuGauge('vu-left', 'Level left', { x: 6, y: 31, width: 88, height: 13 }, 'level_l', false),
			vuGauge('vu-right', 'Level right', { x: 6, y: 47, width: 88, height: 13 }, 'level_r', false),
			{
				id: 'mute-hatch',
				name: 'Mute hatching',
				type: 'group',
				enabled: false,
				x: 0,
				y: 0,
				width: 100,
				height: 100,
				// "/" strokes across the bar area (x 6–94, y 31–60); x spans 14 on the 2:1 strip for a ~45° slope.
				children: [6, 16, 26, 36, 46, 56, 66, 76].map((x) => ({
					type: 'line' as const,
					fromX: x,
					fromY: 60,
					toX: x + 14,
					toY: 31,
					borderWidth: 2,
					borderColor: tmRed,
					borderPosition: 'center' as const,
				})),
			},
			// Wider black marker underneath outlines the blue fader line over the bars.
			vuGauge(
				'vu-fader-outline',
				'Fader position outline',
				{ x: 6, y: 28, width: 88, height: 35 },
				'fader_pos',
				true,
				black,
				7,
			),
			vuGauge('vu-fader', 'Fader position', { x: 6, y: 28, width: 88, height: 35 }, 'fader_pos', true, vuBlue, 3),
		],
		gaugeFontSize,
	)
	// Separate name / value / MUTED texts so only MUTED turns red; white with black outline over a transparent background.
	const vuText = (
		id: string,
		text: string,
		y: number,
		height: number,
		color: number,
		enabled = true,
		x = 0,
		width = 100,
		halign: 'left' | 'center' | 'right' = 'center',
		fontSize = gaugeFontSize,
	) => ({
		id,
		type: 'text' as const,
		enabled,
		x,
		y,
		width,
		height,
		text,
		// fontsize is a percentage of the element height; keep the same on-button size as the full-height labels.
		fontsize: Math.round((fontSize * 100) / height),
		fontsizeAllowShrink: false,
		color,
		outlineColor: black,
		halign,
		valign: 'center' as const,
	})
	presets['fader-vu-encoder'] = {
		...faderVu,
		elements: [
			...faderVu.elements
				.filter((element) => element.id !== 'label')
				.map((element) => (element.id === 'background' ? { ...element, opacity: 0 } : element)),
			vuText('label', '$(local:channel_name)', 0, 28, white, true, 0, 100, 'center', layeredFontSize),
			// Bottom row: live level on the left, fader dB on the right; MUTED replaces both, centred.
			vuText('level', '$(local:current_level)', 66, 32, white, true, 2, 48, 'left'),
			vuText('value', '$(local:current_volume)', 66, 32, white, true, 50, 48, 'right'),
			vuText('muted', 'MUTED', 66, 32, tmRed, false),
			vuText('muted-value', '$(local:current_volume)', 66, 32, white, false),
		],
	}
	// Two keys draw one fader + VU meter: each key covers half of the 0–1 fader-curve range.
	const buttonFader = (orientation: 'vertical' | 'horizontal', half: 'low' | 'high'): LayeredPreset => {
		const high = half === 'high'
		const vertical = orientation === 'vertical'
		const range = high ? { min: 0.5, max: 1 } : { min: 0, max: 0.5 }
		// Bars touch the seam with equal length in both keys so the meter continues across them.
		const along = vertical ? { y: high ? 50 : 0, height: 50 } : { x: high ? 0 : 6, width: 94 }
		const bar = (across: { x: number; width: number } | { y: number; height: number }) =>
			({ ...across, ...along, orientation, ...range }) as VuBounds
		const leftBar = bar(vertical ? { x: 28, width: 18 } : { y: 30, height: 16 })
		const rightBar = bar(vertical ? { x: 54, width: 18 } : { y: 50, height: 16 })
		const markerBox = bar(vertical ? { x: 22, width: 56 } : { y: 26, height: 44 })
		const name = '$(local:channel_name)'
		const volume = '$(local:current_volume)'
		const level = '$(local:current_level)'
		const texts = vertical
			? high
				? [vuText('label', name, 0, 22, white), vuText('value', volume, 22, 22, white)]
				: [vuText('label', level, 72, 22, white)]
			: high
				? [vuText('label', volume, 0, 24, white)]
				: [vuText('label', name, 0, 24, white), vuText('level', level, 72, 22, white)]
		// While muted the value texts hide; the vertical bottom / horizontal right key shows MUTED (or briefly the
		// value after a press) in its bottom row.
		const valueTexts = texts.filter((text) => text.text !== name)
		const faderSlot = vertical !== high
		const slotTexts = faderSlot
			? [vuText('muted', 'MUTED', 72, 22, tmRed, false), vuText('muted-value', volume, 72, 22, white, false)]
			: []
		// "/" strokes clipped to the bar area; 45° on the square key.
		const [x0, x1, y0, y1] = vertical
			? [28, 72, high ? 50 : 0, high ? 100 : 50]
			: [high ? 0 : 6, high ? 94 : 100, 30, 66]
		const hatchLines = []
		for (let c = x0 + y0 + 8; c < x1 + y1; c += 12) {
			const [low, top] = [Math.max(y0, c - x1), Math.min(y1, c - x0)]
			if (top - low < 4) continue
			hatchLines.push({
				type: 'line' as const,
				fromX: c - top,
				fromY: top,
				toX: c - low,
				toY: low,
				borderWidth: 2,
				borderColor: tmRed,
				borderPosition: 'center' as const,
			})
		}
		const amount = high ? 1 : -1
		const step = { actionId: 'preset_adjust_fader', options: { ...localTargetBinding, unit: 'db', amount } } as const
		// Hold-repeat: one step on press, then every 150 ms from 400 ms to ~3 s while the key stays down.
		const holdRepeat = Object.fromEntries(
			Array.from({ length: 18 }, (_, index) => [
				400 + index * 150,
				{ options: { runWhileHeld: true }, actions: [step] },
			]),
		)
		return {
			type: 'layered',
			name: `Button fader (${orientation}, ${vertical ? (high ? 'top' : 'bottom') : high ? 'right' : 'left'})`,
			keywords: ['input', 'playback', 'output', 'submix', 'fader', 'volume', 'level', 'vu', 'meter', 'button', 'key'],
			canvas: { decoration: ButtonGraphicsDecorationType.None },
			elements: [
				{ id: 'background', type: 'box', x: 0, y: 0, width: 100, height: 100, color: tmDark, opacity: 0 },
				vuGauge('vu-left', 'Level left', leftBar, 'level_l', false),
				vuGauge('vu-right', 'Level right', rightBar, 'level_r', false),
				{
					id: 'mute-hatch',
					name: 'Mute hatching',
					type: 'group',
					enabled: false,
					x: 0,
					y: 0,
					width: 100,
					height: 100,
					children: hatchLines,
				},
				vuGauge('vu-fader-outline', 'Fader position outline', markerBox, 'fader_pos', true, black, 7),
				vuGauge('vu-fader', 'Fader position', markerBox, 'fader_pos', true, vuBlue, 3),
				...texts,
				...slotTexts,
			],
			steps: [{ down: [step], up: [], ...holdRepeat }],
			localVariables: faderVu.localVariables,
			feedbacks: [
				{
					feedbackId: 'preset_state',
					options: { ...localTargetBinding, stateType: 'mute' },
					styleOverrides: [
						{ elementId: 'vu-left', elementProperty: 'opacity', override: fixedValue(40) },
						{ elementId: 'vu-right', elementProperty: 'opacity', override: fixedValue(40) },
						{ elementId: 'mute-hatch', elementProperty: 'enabled', override: fixedValue(true) },
						...valueTexts.map((text) => ({
							elementId: text.id,
							elementProperty: 'enabled',
							override: fixedValue(false),
						})),
						...(faderSlot ? [{ elementId: 'muted', elementProperty: 'enabled', override: fixedValue(true) }] : []),
					],
				},
				...(faderSlot
					? [
							{
								feedbackId: 'preset_state' as const,
								options: { ...localTargetBinding, stateType: 'muted_fader_adjusted' as const },
								styleOverrides: [
									{ elementId: 'muted', elementProperty: 'enabled', override: fixedValue(false) },
									{ elementId: 'muted-value', elementProperty: 'enabled', override: fixedValue(true) },
								],
							},
						]
					: []),
			],
		}
	}
	presets['fader-button-vertical-top'] = buttonFader('vertical', 'high')
	presets['fader-button-vertical-bottom'] = buttonFader('vertical', 'low')
	presets['fader-button-horizontal-left'] = buttonFader('horizontal', 'low')
	presets['fader-button-horizontal-right'] = buttonFader('horizontal', 'high')
	if (outputs.length > 0) {
		presets['main-fader-encoder'] = encoder(
			'Main output fader',
			'$(local:channel_name)\n$(local:current_volume)',
			[{ actionId: 'preset_adjust_fader', options: { ...localTargetBinding, unit: 'db', amount: -1 } }],
			[{ actionId: 'preset_adjust_fader', options: { ...localTargetBinding, unit: 'db', amount: 1 } }],
			[
				{
					actionId: 'preset_set_mute',
					options: {
						operation: 'toggle',
						...localTargetBinding,
					},
				},
			],
			[
				{
					variableType: 'feedback',
					variableName: 'target',
					headline: 'Target',
					feedbackId: 'output_target',
					options: { output: mainOutput },
				},
				{
					variableType: 'feedback',
					variableName: 'channel_name',
					feedbackId: 'preset_value',
					options: { ...localTargetBinding, valueType: 'channel_name' },
				},
				{
					variableType: 'feedback',
					variableName: 'current_volume',
					feedbackId: 'preset_value',
					options: { ...localTargetBinding, valueType: 'fader_db' },
				},
			],
			[
				layeredStateFeedback(
					'preset_state',
					{ ...localTargetBinding, stateType: 'mute' },
					tmCyanDark,
					tmCyan,
					'$(local:channel_name)\nMUTED',
				),
			],
			['main', 'output', 'fader', 'volume', 'mute'],
		)
	}

	const gainInput = capabilities.inputGainChannels[0]
	if (gainInput !== undefined) {
		const autoset = capabilities.autosetChannels.includes(gainInput)
		presets['input-gain-encoder'] = encoder(
			'Input gain encoder',
			'$(local:channel_name)\nGAIN $(local:current_gain)',
			[
				{
					actionId: 'preset_adjust_input_gain',
					options: { ...localTargetBinding, amount: globalOsc ? -0.5 : -0.01 },
				},
			],
			[
				{
					actionId: 'preset_adjust_input_gain',
					options: { ...localTargetBinding, amount: globalOsc ? 0.5 : 0.01 },
				},
			],
			autoset ? [{ actionId: 'preset_set_autoset', options: { ...localTargetBinding, operation: 'toggle' } }] : [],
			[
				{
					variableType: 'feedback',
					variableName: 'target',
					headline: 'Target',
					feedbackId: 'input_target',
					options: { input: gainInput },
				},
				{
					variableType: 'feedback',
					variableName: 'channel_name',
					feedbackId: 'preset_value',
					options: { ...localTargetBinding, valueType: 'channel_name_gauge' },
				},
				{
					variableType: 'feedback',
					variableName: 'current_gain',
					feedbackId: 'preset_value',
					options: { ...localTargetBinding, valueType: 'gain' },
				},
				{
					variableType: 'feedback',
					variableName: 'current_gain_gauge',
					feedbackId: 'preset_value',
					options: { ...localTargetBinding, valueType: 'gain_normalized' },
				},
			],
			autoset
				? [
						layeredStateFeedback(
							'preset_state',
							{ ...localTargetBinding, stateType: 'autoset' },
							tmOrangeDark,
							tmOrange,
						),
					]
				: [],
			['input', 'gain', 'preamp', 'autoset'],
			[levelRingGauge('gain-gauge', 'Input gain', 'current_gain_gauge')],
		)
	}

	presets['input-pan-encoder'] = encoder(
		'Pan/balance encoder',
		'$(local:channel_name)\nPAN $(local:current_pan_display)',
		[{ actionId: 'preset_adjust_pan', options: { ...localTargetBinding, amount: -5 } }],
		[{ actionId: 'preset_adjust_pan', options: { ...localTargetBinding, amount: 5 } }],
		[{ actionId: 'preset_set_pan', options: { ...localTargetBinding, value: 0 } }],
		[
			{
				variableType: 'feedback',
				variableName: 'target',
				headline: 'Target',
				feedbackId: 'mixer_target',
				options: baseInputTarget,
			},
			{
				variableType: 'feedback',
				variableName: 'channel_name',
				feedbackId: 'preset_value',
				options: { ...localTargetBinding, valueType: 'channel_name_gauge' },
			},
			{
				variableType: 'feedback',
				variableName: 'current_pan',
				feedbackId: 'preset_value',
				options: { ...localTargetBinding, valueType: 'pan' },
			},
			{
				variableType: 'feedback',
				variableName: 'current_pan_display',
				feedbackId: 'preset_value',
				options: { ...localTargetBinding, valueType: 'pan_display' },
			},
		],
		[
			{
				feedbackId: 'preset_state',
				options: { ...localTargetBinding, stateType: 'pan_centered' },
				styleOverrides: [{ elementId: 'pan-center', elementProperty: 'enabled', override: fixedValue(true) }],
			},
		],
		['pan', 'balance', 'center'],
		[
			{
				id: 'pan-gauge',
				name: 'Pan position',
				type: 'gauge',
				enabled: true,
				x: 0,
				y: 3,
				width: 100,
				height: 100,
				value: { isExpression: true, value: '$(local:current_pan)' },
				min: -100,
				max: 100,
				origin: 0,
				symmetric: false,
				orientation: 'ring',
				reverse: false,
				trackWidth: 100,
				startAngle: 230,
				endAngle: 130,
				ringWidth: 15,
				roundedEnds: true,
				fillEnabled: true,
				multiColour: false,
				stops: [{ value: -100, color: tmOrange, gradient: false }],
				markerEnabled: false,
				trackStyle: 'transparent',
				trackAmount: 0,
			},
			{
				id: 'pan-center',
				name: 'Center marker',
				type: 'circle',
				enabled: false,
				x: 46,
				y: 4,
				width: 8,
				height: 8,
				color: tmOrange,
			},
		],
	)
	if (presets['input-gain-encoder']) encoders.push('input-gain-encoder')
	encoders.push('input-pan-encoder', 'fader-encoder', 'fader-vu-encoder')
	if (presets['main-fader-encoder']) encoders.push('main-fader-encoder')

	presets['input-1-mute'] = simpleButton(
		'Toggle hardware input mute',
		'MUTE',
		[{ actionId: 'set_mute', options: { source: `input:${input}`, operation: 'toggle' } }],
		[
			{
				feedbackId: 'mute_state',
				options: { source: `input:${input}` },
				style: { bgcolor: tmCyanDark, color: tmCyan },
			},
		],
		['mute', 'channel', 'input'],
	)
	channels.push('input-1-mute')

	presets['input-1-solo'] = simpleButton(
		'Toggle hardware input PFL',
		'PFL',
		[{ actionId: 'set_solo', options: { source: `input:${input}`, operation: 'toggle' } }],
		[
			{
				feedbackId: 'solo_state',
				options: { source: `input:${input}` },
				style: { bgcolor: tmOrangeDark, color: tmOrange },
			},
		],
		['pfl', 'solo', 'channel', 'input'],
	)
	channels.push('input-1-solo')

	presets['input-1-peak'] = simpleButton(
		'Input peak/clip indicator',
		'PEAK',
		[],
		[
			{
				feedbackId: 'channel_level_threshold',
				options: {
					row: 'input',
					inputSource: input,
					playbackSource: playback,
					output,
					side: 'either',
					threshold: -1,
				},
				style: { bgcolor: tmRedDark, color: tmRed },
			},
		],
		['peak', 'clip', 'meter', 'level', 'input'],
	)
	channels.push('input-1-peak')

	const inputOptionPresets = [
		['phantom', capabilities.phantomChannels[0], 'Phantom power', '48V', 'set_phantom', 'phantom_state'],
		[
			'instrument',
			capabilities.instrumentChannels[0],
			'Instrument input',
			'INSTR.',
			'set_instrument',
			'instrument_state',
		],
		['pad', capabilities.padChannels[0], 'Input pad', 'PAD', 'set_pad', 'pad_state'],
		['autoset', capabilities.autosetChannels[0], 'AutoSet gain', 'AUTO\nSET', 'set_autoset', 'autoset_state'],
	] as const
	for (const [id, target, name, text, actionId, feedbackId] of inputOptionPresets) {
		if (target === undefined) continue
		presets[`input-${id}`] = simpleButton(
			name,
			text,
			[{ actionId, options: { input: target, operation: 'toggle' } }],
			[{ feedbackId, options: { input: target }, style: { bgcolor: tmOrangeDark, color: tmOrange } }],
			[id, 'input'],
		)
		channels.push(`input-${id}`)
	}

	if (outputs.length > 0) {
		presets['output-loopback'] = simpleButton(
			'Output loopback',
			'LOOP\nBACK',
			[{ actionId: 'set_loopback', options: { output, operation: 'toggle' } }],
			[{ feedbackId: 'loopback_state', options: { output }, style: { bgcolor: tmRedDark, color: tmRed } }],
			['loopback', 'output', 'routing'],
		)
		channels.push('output-loopback')
	}

	const controlRoomPresets = [
		['dim', 'Dim', 'DIM', 'mainDim'],
		['mono', 'Mono', 'MONO', 'mainMono'],
		['talkback', 'Talkback', 'TALK\nBACK', 'mainTalkback'],
		['speaker-b', 'Speaker B', 'SPEA\nKER B', 'mainSpeakerB'],
	] as const
	for (const [id, name, text, control] of controlRoomPresets) {
		const presetId = `control-room-${id}`
		const momentary = id === 'mono'
		presets[presetId] = simpleButton(
			name,
			text,
			[{ actionId: 'control_room', options: { control, operation: momentary ? 'on' : 'toggle' } }],
			[{ feedbackId: 'control_room_state', options: { control }, style: { bgcolor: tmBlue, color: white } }],
			['control room', id],
			momentary ? [{ actionId: 'control_room', options: { control, operation: 'off' } }] : [],
		)
		controlRoom.push(presetId)
	}

	for (let snapshot = 1; snapshot <= 8; snapshot++) {
		const presetId = `snapshot-${snapshot}-recall`
		presets[presetId] = simpleButton(
			`Recall snapshot ${snapshot}`,
			`SNAP ${snapshot}`,
			[{ actionId: 'recall_snapshot', options: { snapshot } }],
			[
				{
					feedbackId: 'active_snapshot',
					options: globalOsc ? { snapshot, modifiedHighlight: 'blink' } : { snapshot },
					style: { bgcolor: tmOrangeDark, color: tmOrange },
				},
			],
			['snapshot', 'recall', String(snapshot)],
		)
		sessions.push(presetId)
	}
	presets.undo = simpleButton('Undo', 'UNDO', [{ actionId: 'undo_redo', options: { command: 'undo' } }], [], ['undo'])
	presets.redo = simpleButton('Redo', 'REDO', [{ actionId: 'undo_redo', options: { command: 'redo' } }], [], ['redo'])
	sessions.push('undo', 'redo')

	if (capabilities.duRec) {
		presets['durec-record-stop'] = layeredButton(
			'DURec Record Toggle',
			'REC',
			[{ actionId: 'durec_transport', options: { command: 'recordStop' } }],
			[{ variableType: 'feedback', variableName: 'durec_time', feedbackId: 'durec_time', options: {} }],
			[layeredStateFeedback('durec_recording', {}, tmRedDark, tmRed, 'REC\n$(local:durec_time)')],
			['durec', 'record', 'stop', 'recorder'],
		)
		presets['durec-play-pause'] = layeredButton(
			'DURec Play / Pause',
			'PLAY',
			[{ actionId: 'durec_transport', options: { command: 'playPause' } }],
			[{ variableType: 'feedback', variableName: 'durec_time', feedbackId: 'durec_time', options: {} }],
			[layeredStateFeedback('durec_playing', {}, tmBlue, white, 'PAUSE\n$(local:durec_time)')],
			['durec', 'play', 'pause'],
		)
		presets['durec-stop'] = simpleButton(
			'DURec Record Stop',
			'STOP',
			[{ actionId: 'durec_transport', options: { command: 'stop' } }],
			[],
			['durec', 'stop'],
		)
		duRec.push('durec-record-stop', 'durec-play-pause', 'durec-stop')

		if (globalOsc) {
			presets['durec-previous'] = simpleButton(
				'DURec previous file',
				'PREV',
				[{ actionId: 'durec_transport', options: { command: 'previous' } }],
				[],
				['durec', 'previous'],
			)
			presets['durec-next'] = simpleButton(
				'DURec next file',
				'NEXT',
				[{ actionId: 'durec_transport', options: { command: 'next' } }],
				[],
				['durec', 'next'],
			)
			duRec.push('durec-previous', 'durec-next')
		}

		if (inputs.length > 0) {
			presets['durec-channel-record'] = simpleButton(
				'DURec channel recording',
				'REC\nCHANNEL',
				[{ actionId: 'durec_channel_record', options: { row: 'input', input, output, operation: 'toggle' } }],
				[
					{
						feedbackId: 'channel_option_state',
						options: {
							row: 'input',
							inputSource: input,
							playbackSource: playback,
							output,
							channelOption: 'recordEnable',
						},
						style: { bgcolor: tmRedDark, color: tmRed },
					},
				],
				['durec', 'channel', 'record enable'],
			)
			duRec.push('durec-channel-record')
		}
	}

	const structure: CompanionPresetSection<ModuleSchema>[] = [
		{
			id: 'stream-deck-plus',
			name: 'Stream Deck + encoders',
			definitions: encoders,
		},
		{
			id: 'button-faders',
			name: 'Button faders',
			definitions: [
				'fader-button-vertical-top',
				'fader-button-vertical-bottom',
				'fader-button-horizontal-left',
				'fader-button-horizontal-right',
			],
		},
		{
			id: 'channel-controls',
			name: 'Channel controls',
			definitions: channels,
		},
		{
			id: 'control-room',
			name: 'Control Room',
			definitions: controlRoom,
		},
		{
			id: 'sessions',
			name: 'Snapshots and history',
			definitions: sessions,
		},
	]
	if (duRec.length > 0) {
		structure.push({
			id: 'durec',
			name: 'DURec',
			definitions: duRec,
		})
	}

	self.setPresetDefinitions(structure, presets)
}

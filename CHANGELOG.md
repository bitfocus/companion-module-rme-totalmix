# Changelog

## 1.2.1

- Cancel pending muted fader display refreshes when disabling or reconfiguring a connection.
- Let a held button repeat adjustments to multiple faders and stop them all on release.
- Align the module runtime and build configuration with the Companion Node.js 26 template.

## 1.2.0

- Refine the Stream Deck + **Fader + VU meter** preset with live peak bars and a fader-position line.
- Add horizontal and vertical two-key fader presets with live meters, mute indication, and hold-to-repeat fader steps.

## 1.1.0

- Add **Active snapshot is modified** feedback for TotalMix FX 2.1 Global OSC.
- Make Global OSC snapshot presets blink while the loaded snapshot has unsaved changes. For an existing button, set **When modified** to **Blink** in its **Snapshot is active** feedback.

## 1.0.1

- Fix Stream Deck + encoder actions failing with "Encoder preset target is unavailable" in Companion 5.0.4.
- Restore encoder channel names, fader/gain/pan values, ring gauges, and state feedback by preserving shared target and value/state options during Companion's option evaluation.
- Remove the unsupported feedback option from the Input peak/clip indicator preset.
- Clarify Windows Global OSC setup, including the global OSC switch, explicit remote destination address, and incoming/outgoing port mapping.

## 1.0.0

- First stable public release.

## 0.1.0

- Initial release.
- Supports TotalMix FX 2.1 Global OSC with dynamic device and channel discovery, authoritative return-state feedback, and direct mixer addressing.
- Supports TotalMix FX 1.96 with device profiles and serialized selector-based OSC control.
- Provides fader, pan/balance, gain, channel, hardware-option, Control Room, snapshot, group, processing, FX, Room EQ, and DURec controls where supported by the connected interface.
- Includes live feedbacks, automatically registered Companion variables for used targets, device-aware presets, and Stream Deck + encoder workflows.

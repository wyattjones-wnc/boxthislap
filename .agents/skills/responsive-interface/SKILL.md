---
name: responsive-interface
description: Design and visually verify responsive page headings, action groups, and forms.
---

Use this skill when adding or changing visible page controls, headings, dialogs, or responsive layouts.

- Establish a clear hierarchy: page identity first, one primary action, then secondary actions. Use quieter styling for secondary actions.
- Keep headings readable at their natural width. On narrow screens, move action groups below the heading instead of squeezing the title into a narrow column.
- Give related actions a deliberate layout with consistent spacing and alignment. Wrap or stack controls at mobile widths; keep touch targets at least 44px high.
- Inspect inherited styles and breakpoint rules before choosing flex or grid. Every grid column containing content must have a viable minimum width; use minmax(0, 1fr) and min-width: 0 where appropriate.
- Preserve complete labels. Avoid overlap, clipped controls, awkward single-word title wrapping, and horizontal page scrolling.
- Verify the actual changed page at 320px, 375px, and a desktop width, including the longest labels and all admin actions. Check bounds and visually inspect screenshots. Tests that only cover a dialog do not validate its surrounding page.
- Deliver only after addressing visible spacing, hierarchy, contrast, wrapping, and alignment problems found in that inspection.

## Settings and switch groups

- Render each setting as its own full-width row with a readable label and a fixed-size switch. Never allow repeated labels and switches to flow as inline text.
- Reset fieldset border, margin, padding, and minimum width explicitly. Use a scoped layout for the form, rows, and action group; styling a switch input alone does not lay out its label or group.
- Place save and cancel actions after the settings group. Keep one primary action, and hide unnecessary reload actions during ordinary editing.
- Do not show guessed enabled states while settings load or after a failed read. Show a concise loading or error state with one recovery action. Translate raw API errors such as “Not found” into useful interface copy.
- Visually inspect both successful and unavailable-service states on the actual settings page at the required widths. Unit and build checks do not replace this review.

---
name: continuum-anti-slop
description: Review or design Continuum interfaces, documentation layouts, colors, icons, and custom controls. Use when combining design references or removing generic visual patterns that distract from setup and context sharing.
---

# Continuum design review

1. Read [DESIGN.md](../../DESIGN.md). Identify the primary user action and the minimum information needed before it.
2. For each reference, identify a reusable behavior and the problem it solves. Combine only patterns with distinct jobs. Use documentation navigation for orientation, an installer prompt for delegation, and Continuum's own two-path mark for identity.
3. Remove headings that repeat labels, ornamental badges, gratuitous gradients, animation that delays reading, and repeated card treatments without a grouping purpose. Give primary and secondary actions visibly different weight.
4. Use one accent for actions. Keep state colors paired with readable labels. Check both themes for text and focus contrast and inspect narrow layouts with long labels.
5. Style semantic buttons, links, and disclosure controls. Verify tab order, keyboard activation, visible feedback, reduced motion, and the no-JavaScript reading path. Review the rendered result before claiming it passes.

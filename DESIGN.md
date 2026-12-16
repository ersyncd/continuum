# Continuum design

Continuum connects browser conversations and coding agents through local context. The first screen should explain what is shared, where it is stored, and how to get started.

## Reference patterns

| Reference | Pattern to apply |
| --- | --- |
| [Vite documentation](https://vite.dev/guide/) | Separate navigation between documents from navigation within an article. Keep the article central and make the current document unmistakable. |
| [Astro Starlight sidebar](https://starlight.astro.build/guides/sidebar/) | Keep a predictable list of pages. On narrow screens, let readers open the documentation menu and section list independently. |
| [uv installation](https://docs.astral.sh/uv/getting-started/installation/) | Group commands by installation method and platform. Place each copy control beside the corresponding command. |
| [WCAG 2.2 contrast minimum](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html) | Check a 4.5:1 minimum for normal text and 3:1 for large text in both themes. |

## Identity and color

Keep the original [Continuum mark](extension/continuum.svg). The crossed paths inside the indigo tile represent context moving in both directions. The Bridge uses exports of the same SVG for browser chrome.

| Role | Light | Dark |
| --- | --- | --- |
| Page | `#f5f7fc` | `#101622` |
| Surface | `#ffffff` | `#171f2f` |
| Text | `#18243a` | `#eef3ff` |
| Secondary text | `#4e5e77` | `#a8b8d1` |
| Action and focus | `#214eb6` | `#a8beff` |
| Selected surface | `#e8efff` | `#233458` |
| Divider | `#d7dfed` | `#36445e` |

Use cobalt for links, the primary action, keyboard focus, and selected navigation. Pair service state colors with readable labels. Start documentation in Light mode and persist explicit Light or Dark selections where storage is available.

## Page composition

- Overview leads with the product headline, one explanation, and **Install Continuum** as the primary action. **How it works** links to the browser–local context–agent diagram. Give local context visual emphasis because it is where both sides exchange information. Use rows for related guides.
- Articles use 16 px body text at 1.65 line height, approximately 68 characters per line, and a clear heading hierarchy. Keep code selectable and allow wide commands to scroll inside their own blocks.
- Give command blocks a distinct dark surface, a lighter header, a copy action, and a slim high-contrast scrollbar. Label shared commands by their action or operating system. Offer Bash, Zsh, and Fish when shell grammar differs and persist one selected shell for the site.
- Mark block languages on the `<code>` element with `data-language`. Use `plaintext` for prompts and sample text. Wrap plaintext within a bounded, vertically scrollable block. Preserve executable line breaks and use horizontal scrolling and language-appropriate syntax colors for code. Keep the copied text identical to the authored snippet.
- Give first-time visitors a short route through installation, browser connection, and agent verification. Highlight verifiable success states and data boundaries. Reserve browser and provider names for requirements and behaviors that differ.
- At desktop widths, show documents to the left and article sections to the right. At 68 rem and below, move sections into a disclosure above the article. At 48 rem and below, put documents into their own disclosure. Keep Overview free of a separate section list.
- Keep product copy provider-neutral. Name a browser, shell, operating system, provider, or agent where prerequisites, behavior, or support differ. Make prerequisites and availability explicit.

## Interaction and review

- Use links for navigation, buttons for actions, and disclosures for grouped navigation. Style each control while preserving keyboard behavior, visible focus, and meaningful status text. Use brief copy, press, and disclosure feedback. Respect reduced motion.
- Keep authored content in [docs/site](docs/site/). The offline pages and the SvelteKit build share the same content, styles, and interaction script. Instructions, links, and command text remain available with scripts disabled.
- Give screenshots explicit dimensions and serve them at an appropriate resolution. Use native lazy loading for images below the first viewport and keep the header mark immediately available. For video demos, use a sized poster and fetch the video when the reader chooses to play it.
- Review Overview and Installation in both themes on narrow and wide screens. Check heading wrapping, active navigation, keyboard disclosure and anchor navigation, copy feedback, and that long commands scroll locally.
- Apply the [Continuum anti-slop skill](skills/continuum-anti-slop/SKILL.md). Add visual weight where it clarifies the flow or the next action. Use spacing and rules to group related material.

## Bridge

Use one compact surface with connection state next to the product title. Keep shared contexts and their access controls visible. Keep the inbox and diagnostics in disclosures. Open the full panel in a centered dialog over the current supported chat. Keep the close button visible while the contents scroll and support Escape and backdrop dismissal. Browser chrome owns the toolbar popup frame.

Use the documentation palette in both Bridge views, with the cobalt tint marking the selected context. Place the shared mark in the popup, panel, browser toolbar, and inline chat controls. Keep Start green and Stop red, with their respective icon and label. For inline controls, match the composer's painted surface and outer corner radii, and use a subtle divider at the join. Keep provider layout and theme decisions local to the conversation page.

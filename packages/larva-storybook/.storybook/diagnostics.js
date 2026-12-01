/**
 * Engineering options shown in the Diagnostics panel instead of the main
 * toolbar. The first option of each is the default.
 */
export const DIAGNOSTICS = [
	{
		key: 'larvaAssets',
		title: 'Assets',
		options: [
			{
				value: 'theme-build',
				title: 'Theme build',
				help: "Serves /assets/build from the theme's own build, then its Larva, and sets pmc_common_urls so theme scripts load the theme's SVG sprite.",
			},
			{
				value: 'preview',
				title: 'Existing preview mapping',
				help: 'Serves /assets exactly as larva server does. Theme async CSS returns empty responses and Larva common.js replaces the theme script; use only to compare with the existing preview.',
			},
		],
	},
	{
		key: 'larvaShell',
		title: 'Document shell',
		options: [
			{
				value: 'theme',
				title: 'Theme blocks only',
				help: "Keeps the theme's base.html stylesheet and script blocks and the preview stubs. Drops the Larva preview's wf-active class, larva-ui CSS/JS, webfontloader.js and Larva common.js.",
			},
			{
				value: 'larva',
				title: 'Larva preview shell',
				help: "Larva's base.html, as the existing preview uses it, including those Larva preview additions.",
			},
		],
	},
	{
		key: 'larvaImages',
		title: 'Images',
		options: [
			{
				value: 'local',
				title: 'Local placeholders',
				help: 'Replaces remote fixture image URLs (src, srcset and lazy attributes) with generated local SVGs of the same size. Fixture files are unchanged.',
			},
			{
				value: 'fixture',
				title: 'Fixture URLs as written',
				help: 'Original fixture URLs; most are unreachable.',
			},
		],
	},
	{
		key: 'larvaFrame',
		title: 'Inspection space',
		options: [
			{
				value: 'auto',
				title: 'Around isolated patterns',
				help: 'Components, modules and objects get labeled space outside their frame; pages render full-bleed. With a selected viewport, the space is above and below only, so the frame keeps the viewport width.',
			},
			{
				value: 'full-bleed',
				title: 'None',
				help: 'Every pattern frame fills the canvas.',
			},
		],
	},
];

export const DIAGNOSTIC_DEFAULTS = Object.fromEntries(
	DIAGNOSTICS.map( ( { key, options } ) => [ key, options[ 0 ].value ] )
);

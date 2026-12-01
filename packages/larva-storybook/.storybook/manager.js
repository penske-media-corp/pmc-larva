import React from 'react';
import { AddonPanel } from 'storybook/internal/components';
import {
	addons,
	types,
	useGlobals,
	useStorybookState,
} from 'storybook/manager-api';

import larva from '../generated/config.js';
import {
	decodeProposal,
	encodeProposal,
	importTokens,
} from '../lib/token-import.mjs';
import { DIAGNOSTICS, DIAGNOSTIC_DEFAULTS } from './diagnostics.js';
import {
	REPORT_EVENT,
	loadStyleIndex,
	parseOff,
	reportKey,
} from './experiments.js';

const h = React.createElement;
const { useEffect, useState } = React;

// Runs before the manager router reads the URL.
const startUrl = new URL( window.location.href );

// Keep the previous About link working, while fresh visits open the guide.
if (
	! startUrl.searchParams.has( 'path' ) ||
	'/docs/about-using-this-storybook--docs' ===
		startUrl.searchParams.get( 'path' )
) {
	startUrl.searchParams.set( 'path', '/docs/docs-start-here--docs' );
	window.history.replaceState( null, '', startUrl );
}

const EXISTING_PREVIEW = {
	larvaAssets: 'preview',
	larvaShell: 'larva',
	larvaImages: 'fixture',
};

const styles = {
	panel: { padding: 16, font: '13px/1.5 system-ui, sans-serif' },
	group: { border: 0, margin: '0 0 16px', padding: 0 },
	legend: { fontWeight: 600, padding: 0, marginBottom: 4 },
	option: { display: 'block', marginBottom: 6 },
	help: { display: 'block', opacity: 0.75, marginLeft: 22 },
	meta: { opacity: 0.75, margin: '0 0 12px' },
	button: { marginRight: 8 },
	table: { borderCollapse: 'collapse', width: '100%', margin: '8px 0 16px' },
	cell: {
		borderTop: '1px solid rgba(128,128,128,.3)',
		padding: '4px 8px 4px 0',
		verticalAlign: 'top',
		textAlign: 'left',
	},
	code: { font: '12px ui-monospace, monospace', wordBreak: 'break-all' },
	error: { color: '#b91c1c' },
	warning: { color: '#92400e' },
	drop: {
		border: '2px dashed rgba(128,128,128,.5)',
		borderRadius: 6,
		padding: 12,
		margin: '8px 0',
	},
	textarea: {
		display: 'block',
		width: '100%',
		minHeight: 90,
		font: '12px ui-monospace, monospace',
		margin: '8px 0',
		boxSizing: 'border-box',
	},
};

function brandOf( globals ) {
	return (
		larva.brands.find( ( item ) => item.id === globals.larvaBrand ) ??
		larva.brands[ 0 ]
	);
}

// Globals arrive from the preview after the first render; until then
// `larvaBrand` is unset and `brandOf` would name the fallback brand.
function useStyleIndex( brand, globals ) {
	const [ state, setState ] = useState( { status: 'loading' } );
	const base = undefined === globals.larvaBrand ? null : brand.base;

	useEffect( () => {
		if ( ! base ) {
			return;
		}

		let active = true;
		let timer;
		const load = () =>
			loadStyleIndex( base ).then( ( result ) => {
				if ( ! active ) {
					return;
				}

				setState( result );

				if ( 'pending' === result.status ) {
					timer = setTimeout( load, 5000 );
				}
			} );

		setState( { status: 'loading' } );
		load();

		return () => {
			active = false;
			clearTimeout( timer );
		};
	}, [ base ] );

	return state;
}

// Panels mount only while their tab is open; keep the latest report.
let lastReport = null;
const reportListeners = new Set();

// The report for the story and globals now selected, or null while the
// preview is still measuring.
function useReport( brand, globals ) {
	const [ report, setReport ] = useState( lastReport );
	const { storyId } = useStorybookState();

	useEffect( () => {
		reportListeners.add( setReport );
		return () => reportListeners.delete( setReport );
	}, [] );

	return report?.key === reportKey( storyId, brand.id, globals )
		? report
		: null;
}

function Measuring() {
	return h(
		'p',
		{ style: styles.meta, 'data-larva-measuring': '' },
		'Measuring the rendered story…'
	);
}

function RadioGroup( { name, title, options, value, onChange } ) {
	return h(
		'fieldset',
		{ style: styles.group },
		h( 'legend', { style: styles.legend }, title ),
		...options.map( ( option ) =>
			h(
				'label',
				{ key: option.value, style: styles.option },
				h( 'input', {
					type: 'radio',
					name,
					value: option.value,
					checked: value === option.value,
					onChange: () => onChange( option.value ),
				} ),
				' ',
				option.title,
				option.help && h( 'small', { style: styles.help }, option.help )
			)
		)
	);
}

function Table( { head, rows } ) {
	return h(
		'table',
		{ style: styles.table },
		h(
			'thead',
			null,
			h(
				'tr',
				null,
				...head.map( ( label ) =>
					h( 'th', { key: label, style: styles.cell }, label )
				)
			)
		),
		h(
			'tbody',
			null,
			...rows.map( ( cells, i ) =>
				h(
					'tr',
					{ key: i },
					...cells.map( ( cell, j ) =>
						h( 'td', { key: j, style: styles.cell }, cell )
					)
				)
			)
		)
	);
}

function code( text ) {
	return h( 'span', { style: styles.code }, text );
}

function IndexStatus( { state, brand } ) {
	if ( 'ready' === state.status ) {
		const { verification, tokenSet, otherTokenSets } = state.index;

		return h(
			'p',
			{ style: styles.meta },
			`${ brand.label } token set: ${ tokenSet ?? 'none' }${
				otherTokenSets.length
					? ` (not covered here: ${ otherTokenSets.join( ', ' ) })`
					: ''
			}. Theme Sass rebuild ${
				verification.reproducible
					? `reproduces the committed CSS byte for byte (${ verification.sass })`
					: 'does not reproduce the committed CSS; compiled-use counts are unavailable'
			}.`
		);
	}

	return h(
		'p',
		{ style: 'unavailable' === state.status ? styles.error : styles.meta },
		'pending' === state.status
			? `Analysing ${ brand.label } stylesheets (rebuilds the theme's Sass once per token; first run takes a few minutes)…`
			: `Style index ${ state.status }${
					state.message ? `: ${ state.message }` : ''
			  }`
	);
}

function effectText( effect ) {
	if ( ! effect ) {
		return '';
	}

	const props = Object.entries( effect.properties )
		.sort( ( a, b ) => b[ 1 ] - a[ 1 ] )
		.slice( 0, 6 )
		.map( ( [ prop, count ] ) => `${ prop } ${ count }` )
		.join( ', ' );

	return `Effect in this story: ${ effect.elementsChanged } of ${
		effect.elementsCompared
	} elements changed computed style${
		props ? ` (${ props })` : ''
	}; document height ${ effect.heightBefore }px → ${ effect.heightAfter }px.${
		effect.settled
			? ''
			: ' The page was still changing before the switch, so some of this may be loading rather than the switch.'
	}`;
}

const STATUS_STYLES = { error: styles.error, unknown: styles.warning };

const themeRuleKind = ( rule ) =>
	rule.override ? ' · on a Larva selector' : ' · theme-only selector';

const plural = ( n, one, many ) => `${ n } ${ 1 === n ? one : many }`;

function tokenStatus( token, applied ) {
	const notes = [];

	if ( applied ) {
		notes.push(
			applied.tokenDefinitions
				? `Previewed through ${ plural(
						applied.tokenDefinitions,
						'token definition',
						'token definitions'
				  ) } in this story`
				: 'Not defined by this story’s stylesheets: no preview effect here'
		);

		if ( applied.themeDefinitions ) {
			notes.push(
				`${ plural(
					applied.themeDefinitions,
					'theme redefinition keeps its',
					'theme redefinitions keep their'
				) } own value`
			);
		}
	}

	notes.push(
		`${ plural(
			token.runtimeUses,
			'var() use',
			'var() uses'
		) } in theme CSS`
	);

	if ( token.compiled.error ) {
		notes.push( `compiled uses unknown: ${ token.compiled.error }` );
	} else if ( token.compiled.count ) {
		notes.push(
			`${ plural(
				token.compiled.count,
				'compiled declaration keeps',
				'compiled declarations keep'
			) } the current value until the theme Sass is rebuilt (not available in this preview)`
		);
	}

	return h(
		'span',
		{ style: token.compiled.count ? styles.warning : null },
		notes.join( '; ' ) + '.'
	);
}

function TokensPanel() {
	const [ globals, updateGlobals ] = useGlobals();
	const brand = brandOf( globals );
	const state = useStyleIndex( brand, globals );
	const report = useReport( brand, globals );
	const [ text, setText ] = useState( '' );
	const [ result, setResult ] = useState( null );
	const catalog = state.index?.tokens ?? [];
	const byName = new Map( catalog.map( ( token ) => [ token.name, token ] ) );
	const proposal = decodeProposal( globals.larvaProposal );
	const proposed = Object.keys( proposal );

	const validate = ( value ) => {
		setText( value );
		setResult( importTokens( value, catalog ) );
	};
	const onDrop = ( event ) => {
		event.preventDefault();
		event.dataTransfer.files[ 0 ]?.text().then( validate );
	};
	const download = () => {
		const link = document.createElement( 'a' );

		link.href = URL.createObjectURL(
			new Blob( [ JSON.stringify( proposal, null, '\t' ) + '\n' ], {
				type: 'application/json',
			} )
		);
		link.download = `${ brand.id }-token-proposal.json`;
		link.click();
	};
	const applied = new Map(
		( report?.tokens.applied ?? [] ).map( ( item ) => [ item.name, item ] )
	);

	return h(
		'div',
		{ style: styles.panel, 'data-larva-panel': 'tokens' },
		h( IndexStatus, { state, brand } ),
		h(
			'p',
			{ style: styles.meta },
			'Supported: Larva token JSON (name: value, as in larva-tokens/build/<brand>.json) or Design Tokens JSON ($value, nested groups joined with "-"). Other exports, including Figma files in other shapes, need conversion to one of these. Preview only: nothing is written to the theme.'
		),
		h(
			'div',
			{
				style: styles.drop,
				onDragOver: ( event ) => event.preventDefault(),
				onDrop,
				'data-larva-token-drop': true,
			},
			'Drop a JSON file here, choose one ',
			h( 'input', {
				type: 'file',
				accept: 'application/json,.json',
				onChange: ( event ) =>
					event.target.files[ 0 ]?.text().then( validate ),
			} ),
			' or paste below.',
			h( 'textarea', {
				style: styles.textarea,
				value: text,
				placeholder: '{ "color-brand-primary": "#0b6e4f" }',
				onChange: ( event ) => setText( event.target.value ),
				'aria-label': 'Token JSON',
			} ),
			h(
				'button',
				{
					type: 'button',
					style: styles.button,
					disabled: 'ready' !== state.status || ! text.trim(),
					onClick: () => validate( text ),
				},
				'Validate'
			)
		),
		result &&
			h(
				'div',
				{ 'data-larva-token-validation': true },
				h(
					'p',
					null,
					`Format: ${ result.format ?? 'not recognised' }. ${
						Object.keys( result.tokens ).length
					} changed, ${
						result.entries.filter(
							( e ) => 'unchanged' === e.status
						).length
					} unchanged, ${
						result.entries.filter( ( e ) => 'unknown' === e.status )
							.length
					} skipped, ${
						result.errors.length +
						result.entries.filter( ( e ) => 'error' === e.status )
							.length
					} errors.`
				),
				...result.errors.map( ( error, i ) =>
					h(
						'p',
						{ key: `e${ i }`, style: styles.error },
						`${ error.path ? `${ error.path }: ` : '' }${
							error.message
						}`
					)
				),
				result.entries.length > 0 &&
					h( Table, {
						head: [
							'Entry',
							'Larva token',
							'Current',
							'Proposed',
							'Result',
						],
						rows: result.entries.map( ( entry ) => [
							code( entry.path ),
							code( byName.has( entry.name ) ? entry.name : '—' ),
							code( entry.current ?? '' ),
							code( entry.value ),
							h(
								'span',
								{
									style:
										STATUS_STYLES[ entry.status ] ?? null,
								},
								`${ entry.status }${
									entry.message ? `: ${ entry.message }` : ''
								}`
							),
						] ),
					} ),
				h(
					'button',
					{
						type: 'button',
						style: styles.button,
						disabled: ! result.canApply,
						onClick: () =>
							updateGlobals( {
								larvaProposal: encodeProposal( result.tokens ),
								larvaTokenView: 'proposed',
							} ),
					},
					result.canApply
						? `Apply ${
								Object.keys( result.tokens ).length
						  } proposed values`
						: 'Fix errors to apply'
				)
			),
		proposed.length > 0 &&
			h(
				'div',
				{ 'data-larva-token-proposal': true },
				h( RadioGroup, {
					name: 'larvaTokenView',
					title: `Proposal (${ proposed.length } tokens)`,
					options: [
						{ value: 'current', title: 'Current tokens' },
						{
							value: 'proposed',
							title: 'Proposed tokens',
							help: 'Sets the token custom properties in the pattern document; theme stylesheets stay on.',
						},
					],
					value: globals.larvaTokenView,
					onChange: ( value ) =>
						updateGlobals( { larvaTokenView: value } ),
				} ),
				h(
					'p',
					null,
					h(
						'button',
						{
							type: 'button',
							style: styles.button,
							onClick: () =>
								updateGlobals( {
									larvaProposal: '',
									larvaTokenView: 'current',
								} ),
						},
						'Reset tokens'
					),
					h(
						'button',
						{
							type: 'button',
							style: styles.button,
							onClick: download,
						},
						'Download proposal'
					)
				),
				report
					? 'proposed' === report.tokens.view &&
							h( 'p', null, effectText( report.effect ) )
					: h( Measuring ),
				report?.tokens.rejected.length > 0 &&
					h(
						'p',
						{ style: styles.error },
						`Not applied (unknown or invalid for ${
							brand.label
						}): ${ report.tokens.rejected.join( ', ' ) }`
					),
				h( Table, {
					head: [ 'Token', 'Current', 'Proposed', 'Preview' ],
					rows: proposed
						.filter( ( name ) => byName.has( name ) )
						.map( ( name ) => [
							code( name ),
							code( byName.get( name ).value ),
							code( proposal[ name ] ),
							tokenStatus(
								byName.get( name ),
								applied.get( name )
							),
						] ),
				} )
			)
	);
}

const PRESETS = [
	{
		id: 'Ltheme',
		title: 'All theme rules off (shared-structure baseline)',
		help: 'Keeps Larva CSS compiled with the brand tokens, token definitions, fonts, markup and scripts. Theme rules are rules not produced by the Larva-only Sass build.',
	},
	{
		id: 'Loverride',
		title: 'Theme rules on Larva selectors off',
		help: 'Theme rules whose selector Larva also styles in the same media context.',
	},
	{
		id: 'Laddition',
		title: 'Theme-only selectors off',
		help: 'Theme rules for selectors Larva does not style. These can still win over Larva rules on the same elements.',
	},
];

function toggle( off, id ) {
	const next = new Set( off );

	if ( next.has( id ) ) {
		next.delete( id );
	} else {
		next.add( id );
	}

	return [ ...next ].join( '_' );
}

function ThemeStylesPanel() {
	const [ globals, updateGlobals ] = useGlobals();
	const brand = brandOf( globals );
	const state = useStyleIndex( brand, globals );
	const report = useReport( brand, globals );
	const [ filter, setFilter ] = useState( 'theme' );
	const off = parseOff( globals.larvaOff );
	const index = state.index;
	const set = ( id ) => updateGlobals( { larvaOff: toggle( off, id ) } );
	const current = report;

	if ( 'base' === globals.larvaStyles ) {
		return h(
			'div',
			{ style: styles.panel },
			'Theme-style switches apply to Theme styles. Choose Styles → Theme styles.'
		);
	}

	const layer = ( rule ) =>
		null === rule.group
			? 'unattributed'
			: index?.groups[ rule.group ].layer;
	const matched = current?.matched ?? [];
	const groups = new Map();

	matched.forEach( ( rule ) => {
		if ( null !== rule.group ) {
			groups.set( rule.group, ( groups.get( rule.group ) || 0 ) + 1 );
		}
	} );

	const shown = matched.filter(
		( rule ) => 'all' === filter || layer( rule ) === filter
	);
	const coverage = current?.sheets.filter( ( sheet ) => sheet.name ) ?? [];

	return h(
		'div',
		{ style: styles.panel, 'data-larva-panel': 'theme-styles' },
		h( IndexStatus, { state, brand } ),
		h(
			'p',
			{ style: styles.meta },
			'Theme stylesheets are on by default. Switches remove rules or declarations in this preview only; markup, fonts, scripts, viewport and tokens stay as selected. Matching uses the rendered document; rules for hover, focus or script-added states may not show as matched.'
		),
		h(
			'p',
			null,
			h(
				'button',
				{
					type: 'button',
					style: styles.button,
					disabled: ! off.size,
					onClick: () => updateGlobals( { larvaOff: '' } ),
				},
				`Reset theme styles${
					off.size ? ` (${ off.size } selected)` : ''
				}`
			)
		),
		current ? h( 'p', null, effectText( current.effect ) ) : h( Measuring ),
		current &&
			h(
				'p',
				{ style: styles.meta },
				`Disabled here: ${ current.switches.disabledRules } rules, ${
					current.switches.disabledDecls
				} declarations. Attributed: ${
					coverage
						.map(
							( sheet ) =>
								`${ sheet.name } ${ sheet.attributed }/${ sheet.rules }`
						)
						.join( ', ' ) || 'no theme stylesheets recognised'
				}.`
			),
		h(
			'fieldset',
			{ style: styles.group },
			h( 'legend', { style: styles.legend }, 'Presets' ),
			...PRESETS.map( ( preset ) =>
				h(
					'label',
					{ key: preset.id, style: styles.option },
					h( 'input', {
						type: 'checkbox',
						checked: off.has( preset.id ),
						disabled: ! index,
						onChange: () => set( preset.id ),
					} ),
					' ',
					preset.title,
					h( 'small', { style: styles.help }, preset.help )
				)
			)
		),
		index &&
			groups.size > 0 &&
			h(
				'fieldset',
				{ style: styles.group },
				h(
					'legend',
					{ style: styles.legend },
					'Source groups with rules matching this story'
				),
				...[ ...groups ]
					.sort(
						( a, b ) =>
							index.groups[ a[ 0 ] ].layer.localeCompare(
								index.groups[ b[ 0 ] ].layer
							) * -1 || b[ 1 ] - a[ 1 ]
					)
					.map( ( [ group, count ] ) =>
						h(
							'label',
							{ key: group, style: styles.option },
							h( 'input', {
								type: 'checkbox',
								checked: off.has( `g${ group }` ),
								onChange: () => set( `g${ group }` ),
							} ),
							` ${ index.groups[ group ].label } (${ index.groups[ group ].layer }, ${ count } matching rules)`
						)
					)
			),
		h( RadioGroup, {
			name: 'larvaRuleFilter',
			title: `Matching rules (${ matched.length })`,
			options: [
				{ value: 'theme', title: 'Theme rules' },
				{ value: 'larva', title: 'Larva CSS rules' },
				{ value: 'all', title: 'All' },
			],
			value: filter,
			onChange: setFilter,
		} ),
		...shown.slice( 0, 300 ).map( ( rule ) =>
			h(
				'details',
				{ key: rule.id, style: { marginBottom: 4 } },
				h(
					'summary',
					null,
					h( 'input', {
						type: 'checkbox',
						checked: ! rule.off,
						title: 'Rule on',
						onChange: () => set( `r${ rule.id }` ),
						onClick: ( event ) => event.stopPropagation(),
					} ),
					' ',
					code( rule.selector ),
					h(
						'small',
						{ style: { opacity: 0.75 } },
						` ${ rule.context ? `${ rule.context } · ` : '' }${
							rule.sheet
						} · ${
							null === rule.group
								? 'unattributed'
								: index.groups[ rule.group ].label
						}${
							'theme' === layer( rule )
								? themeRuleKind( rule )
								: ''
						}`
					)
				),
				...rule.decls.map( ( decl ) =>
					h(
						'label',
						{
							key: decl.id,
							style: { display: 'block', marginLeft: 24 },
						},
						h( 'input', {
							type: 'checkbox',
							checked: ! decl.off,
							disabled: rule.off,
							onChange: () => set( `d${ decl.id }` ),
						} ),
						' ',
						code(
							`${ decl.prop }: ${ decl.value }${
								decl.important ? ' !important' : ''
							}`
						)
					)
				)
			)
		),
		shown.length > 300 &&
			h(
				'p',
				{ style: styles.meta },
				`${ shown.length - 300 } more not listed.`
			)
	);
}

function FixturePatches( { brand } ) {
	const patches = brand.fixturePatches ?? [];

	return h(
		'div',
		{ style: styles.group },
		h(
			'div',
			{ style: styles.legend },
			'Preview fixture patches (not in theme source)'
		),
		patches.length
			? h(
					'div',
					null,
					h(
						'p',
						{ style: styles.meta },
						`Shown only in stories labeled "(preview fixture patch)"; the unlabeled story renders the ${ brand.label } fixture as the theme provides it.`
					),
					...patches.map( ( patch ) =>
						h(
							'p',
							{ key: patch.id },
							h( 'code', { style: styles.code }, patch.id ),
							` patches ${
								patch.fixture
							} for ${ patch.variants.join( ', ' ) }. ${
								patch.reason
							}${
								patch.disableLiveComments
									? ' Live comments are disabled in these stories: the Spot.IM comments launcher is replaced by a notice.'
									: ''
							}`
						)
					)
			  )
			: h( 'p', { style: styles.meta }, `None for ${ brand.label }.` )
	);
}

function DiagnosticsPanel() {
	const [ globals, updateGlobals ] = useGlobals();
	const brand = brandOf( globals );

	if ( 'static' === larva.mode ) {
		return h(
			'div',
			{ style: styles.panel },
			h(
				'p',
				null,
				`Static export: ${ brand.label } examples were pre-rendered with theme build assets, the theme document shell and local placeholder images, with Larva ${ brand.larvaVersion }. Other diagnostics need the local render servers.`
			),
			h( FixturePatches, { brand } )
		);
	}

	const tokenOptions = [
		{
			value: 'theme',
			title: 'Theme tokens',
			help: brand.configBrand
				? `${ brand.configBrand }, from the theme's Larva configuration.`
				: 'This theme configures no Larva brand; it links no token stylesheet except in Larva base styles.',
		},
		...brand.tokens.map( ( token ) => ( {
			value: token,
			title: token,
			help:
				token === brand.configBrand
					? 'Same as theme tokens.'
					: 'Swaps the custom-properties file only; Sass-compiled theme CSS is not rebuilt.',
		} ) ),
	];

	return h(
		'div',
		{ style: styles.panel },
		h(
			'p',
			{ style: styles.meta },
			`${ brand.label }: render server ${ brand.renderServerUrl } (proxied at ${ brand.base }), Larva ${ brand.larvaVersion }, theme ${ brand.appRoot }`
		),
		h(
			'p',
			null,
			h(
				'button',
				{
					type: 'button',
					style: styles.button,
					onClick: () =>
						updateGlobals( {
							...DIAGNOSTIC_DEFAULTS,
							larvaTokens: 'theme',
						} ),
				},
				'Reset diagnostics'
			),
			h(
				'button',
				{
					type: 'button',
					style: styles.button,
					onClick: () => updateGlobals( EXISTING_PREVIEW ),
				},
				'Reproduce existing preview'
			)
		),
		h( FixturePatches, { brand } ),
		h( RadioGroup, {
			name: 'larvaTokens',
			title: brand.tokens.length
				? 'Token set file'
				: `Token set file (${ brand.label } serves no token sets)`,
			options: tokenOptions,
			value: brand.tokens.includes( globals.larvaTokens )
				? globals.larvaTokens
				: 'theme',
			onChange: ( value ) => updateGlobals( { larvaTokens: value } ),
		} ),
		...DIAGNOSTICS.map( ( diagnostic ) =>
			h( RadioGroup, {
				key: diagnostic.key,
				name: diagnostic.key,
				title: diagnostic.title,
				options: diagnostic.options,
				value:
					globals[ diagnostic.key ] ??
					DIAGNOSTIC_DEFAULTS[ diagnostic.key ],
				onChange: ( value ) =>
					updateGlobals( { [ diagnostic.key ]: value } ),
			} )
		)
	);
}

addons.register( 'larva-storybook', ( api ) => {
	api.on( REPORT_EVENT, ( report ) => {
		lastReport = report;
		reportListeners.forEach( ( listener ) => listener( report ) );
	} );

	[
		[ 'tokens', 'Tokens', TokensPanel ],
		[ 'theme-styles', 'Theme styles', ThemeStylesPanel ],
		[ 'diagnostics', 'Diagnostics', DiagnosticsPanel ],
	].forEach( ( [ id, title, Panel ] ) =>
		addons.add( `larva-storybook/${ id }`, {
			type: types.PANEL,
			title,
			render: ( { active } ) =>
				h( AddonPanel, { active }, active ? h( Panel ) : null ),
		} )
	);
} );

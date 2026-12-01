import { addons } from 'storybook/preview-api';

import larva from '../generated/config.js';
import { renderFile } from '../lib/static-paths.mjs';
import { DIAGNOSTIC_DEFAULTS } from './diagnostics.js';
import { REPORT_EVENT, applyExperiments, reportKey } from './experiments.js';

const INSPECTION_SPACE = 24;

// Widths at Larva's breakpoints (larva-scss tokens/_sizing.scss).
const VIEWPORTS = {
	mobile: {
		name: 'Mobile 375',
		styles: { width: '375px', height: '812px' },
		type: 'mobile',
	},
	tablet: {
		name: 'Tablet 768',
		styles: { width: '768px', height: '1024px' },
		type: 'tablet',
	},
	desktop: {
		name: 'Desktop 1000',
		styles: { width: '1000px', height: '900px' },
		type: 'desktop',
	},
	desktopXl: {
		name: 'Desktop XL 1260',
		styles: { width: '1260px', height: '900px' },
		type: 'desktop',
	},
	desktopXxl: {
		name: 'Desktop XXL 1400',
		styles: { width: '1400px', height: '900px' },
		type: 'desktop',
	},
};

function brandFor( globals ) {
	return (
		larva.brands.find( ( brand ) => brand.id === globals.larvaBrand ) ??
		larva.brands[ 0 ]
	);
}

function renderUrl( brand, ref, variant, globals, fixtures ) {
	if ( 'static' === larva.mode ) {
		return `${ brand.base }/${ renderFile( {
			...ref,
			variant,
			fixtures,
			styles: 'base' === globals.larvaStyles ? 'base' : 'theme',
		} ) }`;
	}

	const query = new URLSearchParams( {
		source: ref.source,
		type: ref.type,
		name: ref.name,
		variant,
	} );

	if ( 'patched' === fixtures ) {
		query.set( 'fixtures', 'patched' );
	}

	if ( 'base' === globals.larvaStyles ) {
		query.set( 'styles', 'base' );
	}

	if ( brand.tokens.includes( globals.larvaTokens ) ) {
		query.set( 'tokens', globals.larvaTokens );
	}

	if ( 'theme-build' === globals.larvaAssets ) {
		query.set( 'assets', 'theme-build' );
	}

	if ( 'theme' === globals.larvaShell ) {
		query.set( 'shell', 'theme' );
	}

	if ( 'local' === globals.larvaImages ) {
		query.set( 'images', 'local' );
	}

	return `${ brand.base }/__larva/render?${ query }`;
}

/**
 * Diagnostics that differ from the defaults, for the canvas caption.
 *
 * @param {Object} brand   Selected brand from the generated config.
 * @param {Object} globals Storybook globals.
 * @return {string[]} Caption notes.
 */
function diagnosticNotes( brand, globals ) {
	if ( 'static' === larva.mode ) {
		return [];
	}

	const notes = Object.entries( DIAGNOSTIC_DEFAULTS )
		.filter(
			( [ key, value ] ) => globals[ key ] && globals[ key ] !== value
		)
		.map(
			( [ key ] ) =>
				`${ key.replace( /^larva/, '' ) }: ${ globals[ key ] }`
		);

	if ( globals.larvaTokens && 'theme' !== globals.larvaTokens ) {
		notes.push(
			brand.tokens.includes( globals.larvaTokens )
				? `Tokens: ${ globals.larvaTokens }`
				: `Tokens: ${ globals.larvaTokens } is not served by ${ brand.label }; theme tokens used`
		);
	}

	return notes;
}

function caption( text ) {
	const element = document.createElement( 'div' );

	element.style.cssText =
		'flex: none; font: 12px/1.4 system-ui, sans-serif; color: #4b5563; padding: 0 0 8px;';
	element.textContent = text;

	return element;
}

function unavailable( brand, title, name, larvaParameters ) {
	const others = larva.brands
		.filter( ( other ) =>
			larvaParameters.brands[ other.id ]?.variants.includes(
				larvaParameters.variant
			)
		)
		.map( ( other ) => other.label );
	const element = document.createElement( 'div' );

	element.setAttribute( 'data-larva-storybook-unavailable', brand.id );
	element.style.cssText =
		'font: 14px/1.5 system-ui, sans-serif; color: #374151; padding: 32px;';
	element.innerHTML = `<strong>Not in the ${ brand.label } inventory.</strong><br>`;
	element.append(
		`${ title } / ${ name } has no ${
			brand.label
		} fixture. Available for: ${ others.join(
			', '
		) }. Choose another Brand to view it.`
	);

	return element;
}

function unpatched( brand, title, name ) {
	const element = document.createElement( 'div' );

	element.setAttribute( 'data-larva-storybook-unpatched', brand.id );
	element.style.cssText =
		'font: 14px/1.5 system-ui, sans-serif; color: #374151; padding: 32px;';
	element.innerHTML = `<strong>No ${ brand.label } preview fixture patch.</strong><br>`;
	element.append(
		`${ title } / ${ name } patches fixture data for another brand only. The story without "preview fixture patch" shows the ${ brand.label } fixture as the theme provides it.`
	);

	return element;
}

/**
 * Canvas caption for a patched story, naming what the preview changed.
 *
 * @param {Array} patches Patch metadata from the generated story.
 * @return {string} Caption text.
 */
function patchNote( patches ) {
	return `Preview fixture patch, not in theme source: ${ patches
		.map(
			( patch ) => `${ patch.id } adds missing data to ${ patch.fixture }`
		)
		.join( '; ' ) }.${
		patches.some( ( patch ) => patch.disableLiveComments )
			? ' Live comments are disabled (Spot.IM launcher removed).'
			: ''
	} The story without this label shows the theme fixture's own result.`;
}

function renderPattern(
	args,
	{ id, parameters, globals, viewMode, title, name }
) {
	const brand = brandFor( globals );
	const { variant, frame: frameType, brands, fixtures } = parameters.larva;
	const ref = brands[ brand.id ];

	if ( ! ref || ! ref.variants.includes( variant ) ) {
		return unavailable( brand, title, name, parameters.larva );
	}

	const patches =
		'patched' === fixtures ? ref.fixturePatches?.[ variant ] : null;

	if ( 'patched' === fixtures && ! patches ) {
		return unpatched( brand, title, name );
	}

	const inspect =
		'inspect' === frameType && 'full-bleed' !== globals.larvaFrame;
	// `viewport` is `{ value }`, or a plain key when set from the URL.
	const fixedViewport = Boolean(
		globals.viewport?.value ??
			( 'string' === typeof globals.viewport && globals.viewport )
	);
	const notes = diagnosticNotes( brand, globals );
	const container = document.createElement( 'div' );
	const frame = document.createElement( 'iframe' );

	container.setAttribute(
		'data-larva-storybook-frame',
		inspect ? 'inspect' : 'page'
	);
	container.style.cssText = `display: flex; flex-direction: column; box-sizing: border-box; height: ${
		'docs' === viewMode ? '480px' : '100vh'
	};${
		inspect
			? ` padding: ${ INSPECTION_SPACE }px ${
					fixedViewport ? 0 : INSPECTION_SPACE
			  }px; background: repeating-linear-gradient(45deg, #f3f4f6 0 8px, #e5e7eb 8px 9px);`
			: ''
	}`;

	frame.src = renderUrl( brand, ref, variant, globals, fixtures );
	frame.title = `${ brand.label }: ${ ref.source } ${ ref.type } ${
		ref.name
	} ${ variant }${ patches ? ' (preview fixture patch)' : '' }`;
	frame.style.cssText =
		'display: block; flex: 1; width: 100%; min-height: 0; border: 0; background: #fff;';

	if ( 'docs' === viewMode ) {
		frame.loading = 'lazy';
	} else {
		frame.addEventListener( 'load', () =>
			applyExperiments( frame, {
				globals,
				base: brand.base,
				emit: ( report ) =>
					addons.getChannel().emit( REPORT_EVENT, {
						...report,
						brand: brand.id,
						story: frame.title,
						key: reportKey( id, brand.id, globals ),
					} ),
			} )
		);
	}

	if ( inspect ) {
		const label = caption( '' );
		const describe = () => {
			label.textContent = [
				`Inspection space, not part of the pattern: ${ INSPECTION_SPACE }px ${
					fixedViewport ? 'above and below' : 'around'
				} the pattern frame. Pattern frame width ${
					frame.clientWidth
				}px.`,
				...notes,
			].join( ' · ' );
		};

		new window.ResizeObserver( describe ).observe( frame );
		container.append( label );
	} else if ( notes.length ) {
		container.append( caption( `Diagnostics: ${ notes.join( ' · ' ) }` ) );
	}

	if ( patches ) {
		const note = caption( patchNote( patches ) );

		note.setAttribute( 'data-larva-storybook-fixture-patch', '' );
		container.prepend( note );
	}

	container.append( frame );

	return container;
}

/** @type { import('@storybook/html-vite').Preview } */
const preview = {
	render: renderPattern,
	globalTypes: {
		larvaBrand: {
			description:
				"Brand: that theme's own render server, templates, fixtures and build assets",
			toolbar: {
				title: 'Brand',
				icon: 'globe',
				items: larva.brands.map( ( brand ) => ( {
					value: brand.id,
					title: brand.label,
				} ) ),
				dynamicTitle: true,
			},
		},
		larvaStyles: {
			description:
				'Styles: theme stylesheets, or Larva base CSS with brand tokens and fonts (not isolated brand overrides; see About)',
			toolbar: {
				title: 'Styles',
				icon: 'paintbrush',
				items: [
					{ value: 'theme', title: 'Theme styles' },
					{ value: 'base', title: 'Larva base styles' },
				],
				dynamicTitle: true,
			},
		},
		larvaTokens: { description: 'Token experiment (Diagnostics panel)' },
		larvaAssets: { description: 'Asset routing (Diagnostics panel)' },
		larvaShell: { description: 'Document shell (Diagnostics panel)' },
		larvaImages: { description: 'Image sources (Diagnostics panel)' },
		larvaFrame: { description: 'Inspection space (Diagnostics panel)' },
		larvaProposal: { description: 'Imported token values (Tokens panel)' },
		larvaTokenView: { description: 'Current or proposed tokens' },
		larvaOff: { description: 'Disabled theme rules (Theme styles panel)' },
	},
	initialGlobals: {
		larvaBrand: larva.defaultBrand,
		larvaStyles: 'theme',
		larvaTokens: 'theme',
		larvaProposal: '',
		larvaTokenView: 'current',
		larvaOff: '',
		...DIAGNOSTIC_DEFAULTS,
	},
	parameters: {
		layout: 'fullscreen',
		viewport: { options: VIEWPORTS },
		controls: { disable: true },
		actions: { disable: true },
		interactions: { disable: true },
		options: {
			// Storybook requires a self-contained function. Listed groups come
			// first in the given order (`*` marks the rest), then titles sort
			// alphabetically; stories within a title keep their CSF order.
			storySort: ( a, b ) => {
				const ORDER = {
					'': [
						'Docs',
						'Pages',
						'Site chrome',
						'Editorial',
						'Engagement',
						'Foundations',
						'Catalog',
						'Diagnostics',
					],
					Docs: [
						'Start Here',
						'Exploring This Storybook',
						'Theme Styles and Overrides',
						'Importing Tokens',
						'Fixtures and Known Issues',
						'Validation and Limitations',
					],
					Pages: [ 'Homepage', 'Article', 'Section', 'More pages' ],
					'Site chrome': [ 'Headers', 'Navigation', 'Footers' ],
					Editorial: [
						'Story cards',
						'Collections',
						'Article content',
					],
					'Editorial/Article content': [
						'*',
						'Key takeaways',
						'Author details',
						'Related stories',
					],
					Engagement: [ 'Newsletters', 'Subscriptions' ],
					Diagnostics: [ 'Larva patterns', 'Test fixtures' ],
				};
				const left = a.title.split( '/' );
				const right = b.title.split( '/' );

				for (
					let i = 0;
					i < Math.min( left.length, right.length );
					i++
				) {
					if ( left[ i ] !== right[ i ] ) {
						const order =
							ORDER[ left.slice( 0, i ).join( '/' ) ] ?? [];
						const rest = order.includes( '*' )
							? order.indexOf( '*' )
							: order.length;
						const rank = ( segment ) =>
							order.includes( segment )
								? order.indexOf( segment )
								: rest;

						return (
							rank( left[ i ] ) - rank( right[ i ] ) ||
							left[ i ].localeCompare( right[ i ], 'en', {
								sensitivity: 'base',
							} )
						);
					}
				}

				return 0;
			},
		},
	},
};

export default preview;

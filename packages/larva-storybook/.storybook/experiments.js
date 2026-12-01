// Token proposals and theme-style switches, applied in the browser to the
// pattern document after it loads. The pattern frame must be same-origin
// (Storybook's brand proxy or a static export).

import { createKeyer, fnv1a, sheetHash } from '../lib/css-keys.mjs';
import { checkProposal, decodeProposal } from '../lib/token-import.mjs';

export const REPORT_EVENT = 'larva-storybook/experiment-report';

// Identifies the state a report was measured in, so panels never show a
// report from an earlier story or switch selection.
export function reportKey( storyId, brandId, globals ) {
	return [
		storyId,
		brandId,
		globals.larvaStyles || 'theme',
		globals.larvaProposal || '',
		globals.larvaTokenView || 'current',
		globals.larvaOff || '',
	].join( '|' );
}

// Computed properties compared for the effect summary. Geometry is left
// out because it also changes while fonts and images load.
const EFFECT_PROPERTIES = [
	'color',
	'background-color',
	'background-image',
	'border-top-color',
	'border-bottom-color',
	'border-top-width',
	'border-bottom-width',
	'font-family',
	'font-size',
	'font-weight',
	'font-style',
	'line-height',
	'letter-spacing',
	'text-transform',
	'text-decoration-line',
	'margin-top',
	'margin-right',
	'margin-bottom',
	'margin-left',
	'padding-top',
	'padding-right',
	'padding-bottom',
	'padding-left',
	'display',
	'position',
	'flex-direction',
	'justify-content',
	'align-items',
	'opacity',
	'visibility',
];
const MAX_ELEMENTS = 2000;

const indexes = new Map();

/**
 * The brand's style index (compiled-use counts and rule attribution).
 *
 * @param {string} base Brand URL base.
 * @return {Promise<Object>} `{ status, index?, message? }`.
 */
export function loadStyleIndex( base ) {
	if ( ! indexes.has( base ) ) {
		indexes.set(
			base,
			fetch( `${ base }/__larva/style-index.json` )
				.then( async ( response ) => {
					if ( 200 === response.status ) {
						return {
							status: 'ready',
							index: await response.json(),
						};
					}

					indexes.delete( base );
					return {
						status:
							202 === response.status ? 'pending' : 'unavailable',
						message: ( await response.json().catch( () => ( {} ) ) )
							.error,
					};
				} )
				.catch( ( e ) => {
					indexes.delete( base );
					return { status: 'unavailable', message: e.message };
				} )
		);
	}

	return indexes.get( base );
}

export function parseOff( value ) {
	return new Set(
		String( value || '' )
			.split( '_' )
			.filter( Boolean )
	);
}

function snapshot( doc ) {
	const elements = [ ...doc.body.querySelectorAll( '*' ) ].slice(
		0,
		MAX_ELEMENTS
	);
	const view = doc.defaultView;

	return {
		elements,
		values: elements.map( ( element ) => {
			const style = view.getComputedStyle( element );

			return EFFECT_PROPERTIES.map( ( prop ) =>
				style.getPropertyValue( prop )
			);
		} ),
	};
}

const SETTLE_MS = 5000;
const pause = ( ms ) => new Promise( ( resolve ) => setTimeout( resolve, ms ) );

function signature( doc ) {
	const { elements, values } = snapshot( doc );

	return `${ elements.length }|${ fnv1a( values.join( '|' ) ) }`;
}

// Themes load stylesheets and fonts after the load event and scripts add
// elements, so the baseline waits for pending styles and a stable snapshot.
async function settle( doc ) {
	const deadline = Date.now() + SETTLE_MS;
	const pending = () =>
		[
			...doc.querySelectorAll(
				'link[rel~="stylesheet"], link[rel="preload"][as="style"]'
			),
		].some( ( link ) => 'preload' === link.rel || ! link.sheet );

	while ( pending() && Date.now() < deadline ) {
		await pause( 100 );
	}

	await Promise.race( [
		doc.fonts?.ready,
		pause( Math.max( 0, deadline - Date.now() ) ),
	] );

	let previous = signature( doc );

	while ( Date.now() < deadline ) {
		await pause( 300 );
		const current = signature( doc );

		if ( current === previous ) {
			return true;
		}

		previous = current;
	}

	return false;
}

function effectOf( doc, before ) {
	const after = before.elements.map( ( element ) => {
		const style = doc.defaultView.getComputedStyle( element );

		return EFFECT_PROPERTIES.map( ( prop ) =>
			style.getPropertyValue( prop )
		);
	} );
	const properties = {};
	let elements = 0;

	after.forEach( ( values, i ) => {
		let changed = false;

		values.forEach( ( value, j ) => {
			if ( value !== before.values[ i ][ j ] ) {
				properties[ EFFECT_PROPERTIES[ j ] ] =
					( properties[ EFFECT_PROPERTIES[ j ] ] || 0 ) + 1;
				changed = true;
			}
		} );

		elements += changed ? 1 : 0;
	} );

	return {
		elementsCompared: before.elements.length,
		elementsChanged: elements,
		properties,
	};
}

function ruleCount( doc, text ) {
	if ( ! text.trim() ) {
		return 0;
	}

	try {
		const sheet = new doc.defaultView.CSSStyleSheet();

		sheet.replaceSync( text );
		return sheet.cssRules.length;
	} catch ( e ) {
		return -1;
	}
}

// Themes concatenate several compiled inline files (and hand-written
// rules) into one <style>. Find each indexed file in the text by its head,
// confirm it by hash, then map top-level rule ranges to files by parsing
// each piece separately. Returns null when the pieces do not add up.
function inlineSegments( doc, text, total, index ) {
	const found = [];

	Object.entries( index.sheets ).forEach( ( [ name, entry ] ) => {
		if ( ! entry.head ) {
			return;
		}

		for (
			let at = text.indexOf( entry.head );
			-1 !== at;
			at = text.indexOf( entry.head, at + 1 )
		) {
			if ( fnv1a( text.substr( at, entry.length ) ) === entry.hash ) {
				found.push( { name, from: at, to: at + entry.length } );
				break;
			}
		}
	} );

	if ( ! found.length ) {
		return null;
	}

	found.sort( ( a, b ) => a.from - b.from );

	const pieces = [];
	let cursor = 0;

	found.forEach( ( segment ) => {
		if ( segment.from < cursor ) {
			return;
		}

		pieces.push( { name: null, text: text.slice( cursor, segment.from ) } );
		pieces.push( {
			name: segment.name,
			text: text.slice( segment.from, segment.to ),
		} );
		cursor = segment.to;
	} );
	pieces.push( { name: null, text: text.slice( cursor ) } );

	const segments = [];
	let start = 0;

	for ( const piece of pieces ) {
		const count = ruleCount( doc, piece.text );

		if ( count < 0 ) {
			return null;
		}

		if ( count ) {
			segments.push( {
				name: piece.name,
				from: start,
				to: start + count,
			} );
		}

		start += count;
	}

	return start === total ? segments : null;
}

// Top-level rule ranges of a stylesheet, each with the indexed file it
// came from (or null).
function segmentsOf( doc, sheet, list, index ) {
	const all = ( name ) => [ { name, from: 0, to: list.length } ];
	const href = sheet.href ? new URL( sheet.href ).pathname : '';
	const linked = href.match( /\/build\/css\/([^/]+\.css)$/ );

	if ( linked ) {
		return all( index?.sheets[ linked[ 1 ] ] ? linked[ 1 ] : null );
	}

	const text = sheet.href ? '' : sheet.ownerNode?.textContent || '';

	if ( ! text || ! index ) {
		return all( null );
	}

	const hash = sheetHash( text );
	const exact = Object.keys( index.sheets ).find(
		( name ) => index.sheets[ name ].hash === hash
	);

	if ( exact ) {
		return all( exact );
	}

	return inlineSegments( doc, text, list.length, index ) ?? all( null );
}

function contextOf( rule ) {
	const chain = [];

	for ( let parent = rule.parentRule; parent; parent = parent.parentRule ) {
		if ( parent.media ) {
			chain.unshift( `@media ${ parent.media.mediaText }` );
		} else if ( parent.conditionText ) {
			chain.unshift( `@supports ${ parent.conditionText }` );
		}
	}

	return chain.join( ' ' );
}

function styleRulesOf( list, out = [] ) {
	for ( const rule of list ) {
		if ( rule.selectorText !== undefined && rule.style ) {
			out.push( rule );
		} else if ( rule.cssRules && ! ( 'name' in rule && rule.type === 7 ) ) {
			styleRulesOf( rule.cssRules, out );
		}
	}

	return out;
}

function matches( doc, selector ) {
	const element = selector
		.replace( /::?[a-z-]+(\([^)]*\))?/gi, ( pseudo ) =>
			/^:(not|is|where|has|nth-|first-child|last-child|only-child|first-of-type|last-of-type|only-of-type|root|empty|checked|disabled)/i.test(
				pseudo
			)
				? pseudo
				: ''
		)
		.trim();

	try {
		return Boolean( doc.querySelector( element || '*' ) );
	} catch ( e ) {
		return false;
	}
}

/**
 * Index the document's stylesheets: every style rule with its id,
 * attribution and declarations.
 *
 * @param {Document} doc   Pattern document.
 * @param {?Object}  index Style index.
 * @return {Object} `{ rules, sheets }`.
 */
function collectRules( doc, index ) {
	const rules = [];
	const sheets = [];

	for ( const sheet of doc.styleSheets ) {
		let list;

		try {
			list = sheet.cssRules;
		} catch ( e ) {
			sheets.push( { href: sheet.href, readable: false } );
			continue;
		}

		segmentsOf( doc, sheet, list, index ).forEach( ( segment, part ) => {
			const { name } = segment;
			const keyer = createKeyer();
			const indexed = name ? index.sheets[ name ].rules : null;
			const found = styleRulesOf(
				[ ...list ].slice( segment.from, segment.to )
			);
			const fallback = sheet.href
				? new URL( sheet.href ).pathname.split( '/' ).pop()
				: `inline style ${ sheets.length + 1 }.${ part + 1 }`;
			let attributed = 0;

			found.forEach( ( rule ) => {
				const context = contextOf( rule );
				const key = keyer( context, rule.selectorText );
				const entry = indexed?.[ key ];
				const id = fnv1a( `${ name || fallback }|${ key }` );

				attributed += entry ? 1 : 0;
				rules.push( {
					id,
					rule,
					href: sheet.href ? new URL( sheet.href ).pathname : '',
					sheet: name || fallback,
					context,
					selector: rule.selectorText,
					group: entry ? entry[ 0 ] : null,
					override: entry ? 1 === entry[ 1 ] : false,
					decls: [ ...rule.style ].map( ( prop ) => ( {
						id: fnv1a( `${ id }|${ prop }` ),
						prop,
						value: rule.style.getPropertyValue( prop ),
						priority: rule.style.getPropertyPriority( prop ),
					} ) ),
				} );
			} );

			sheets.push( {
				name,
				href: sheet.href,
				readable: true,
				rules: found.length,
				attributed,
			} );
		} );
	}

	return { rules, sheets };
}

function layerOf( rule, index ) {
	return null === rule.group
		? 'unattributed'
		: index.groups[ rule.group ].layer;
}

function isTokenDefinition( entry, index ) {
	if ( /\/tokens\/[a-z0-9-]+\.custom-properties\.css$/.test( entry.href ) ) {
		return true;
	}

	return (
		null !== entry.group && 'tokens' === index?.groups[ entry.group ].layer
	);
}

function isOff( rule, decl, off, index ) {
	if (
		off.has( `r${ rule.id }` ) ||
		( decl && off.has( `d${ decl.id }` ) )
	) {
		return true;
	}

	if ( null === rule.group || ! index ) {
		return false;
	}

	return (
		off.has( `g${ rule.group }` ) ||
		( 'theme' === layerOf( rule, index ) &&
			( off.has( 'Ltheme' ) ||
				off.has( rule.override ? 'Loverride' : 'Laddition' ) ) )
	);
}

/**
 * Apply the experiment globals to a loaded pattern document and report.
 *
 * @param {HTMLIFrameElement} frame           Pattern frame.
 * @param {Object}            options
 * @param {Object}            options.globals Storybook globals.
 * @param {string}            options.base    Brand URL base.
 * @param {Function}          options.emit    Report callback.
 */
export async function applyExperiments( frame, { globals, base, emit } ) {
	let doc;

	try {
		doc = frame.contentDocument;
	} catch ( e ) {
		doc = null;
	}

	if ( ! doc?.body ) {
		emit( {
			status: 'unavailable',
			message:
				'The pattern document is not readable from Storybook (cross-origin).',
		} );
		return;
	}

	const loaded = await loadStyleIndex( base );
	const index = loaded.index ?? null;
	const settled = await settle( doc );
	const before = snapshot( doc );
	const heightBefore = doc.documentElement.scrollHeight;
	const { rules, sheets } = collectRules( doc, index );
	const off = parseOff( globals.larvaOff );
	const proposed = 'proposed' === globals.larvaTokenView;
	const decoded = decodeProposal( globals.larvaProposal );
	const proposal = index
		? checkProposal( decoded, index.tokens )
		: { tokens: {}, rejected: Object.keys( decoded ) };
	const tokenResults = [];
	const matched = [];
	let disabledRules = 0;
	let disabledDecls = 0;

	rules.forEach( ( entry ) => {
		const ruleMatches = matches( doc, entry.selector );

		if ( ruleMatches ) {
			matched.push( entry );
		}

		if ( isOff( entry, null, off, index ) ) {
			entry.rule.style.cssText = '';
			entry.off = true;
			disabledRules++;
			return;
		}

		entry.decls.forEach( ( decl ) => {
			if ( isOff( entry, decl, off, index ) ) {
				entry.rule.style.removeProperty( decl.prop );
				decl.off = true;
				disabledDecls++;
			}
		} );
	} );

	if ( proposed ) {
		Object.entries( proposal.tokens ).forEach( ( [ name, value ] ) => {
			const prop = `--${ name }`;
			const defining = rules.filter(
				( entry ) =>
					! entry.off && entry.rule.style.getPropertyValue( prop )
			);
			// A token file change replaces Larva's token definitions; the
			// theme's own definitions of the same property keep their values.
			const fromTokens = defining.filter( ( entry ) =>
				isTokenDefinition( entry, index )
			);

			fromTokens.forEach( ( entry ) =>
				entry.rule.style.setProperty(
					prop,
					value,
					entry.rule.style.getPropertyPriority( prop )
				)
			);

			tokenResults.push( {
				name,
				value,
				tokenDefinitions: fromTokens.length,
				themeDefinitions: defining.length - fromTokens.length,
			} );
		} );
	}

	await new Promise( ( resolve ) =>
		doc.defaultView.requestAnimationFrame( () =>
			doc.defaultView.requestAnimationFrame( resolve )
		)
	);

	emit( {
		status: 'ready',
		index: { status: loaded.status, message: loaded.message },
		styles: globals.larvaStyles || 'theme',
		sheets,
		tokens: {
			view: proposed ? 'proposed' : 'current',
			applied: tokenResults,
			rejected: proposal.rejected,
		},
		switches: {
			selected: [ ...off ],
			disabledRules,
			disabledDecls,
		},
		effect: {
			...effectOf( doc, before ),
			heightBefore,
			heightAfter: doc.documentElement.scrollHeight,
			settled,
		},
		matched: matched.map( ( entry ) => ( {
			id: entry.id,
			sheet: entry.sheet,
			context: entry.context,
			selector: entry.selector,
			group: entry.group,
			override: entry.override,
			off: Boolean( entry.off ),
			decls: entry.decls.map( ( decl ) => ( {
				id: decl.id,
				prop: decl.prop,
				value: decl.value,
				important: 'important' === decl.priority,
				off: Boolean( decl.off || entry.off ),
			} ) ),
		} ) ),
	} );
}

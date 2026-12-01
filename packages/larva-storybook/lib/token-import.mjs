// Token proposal import: parses a supported JSON export, maps names to the
// brand's Larva tokens and validates values for each token's type.
//
// Supported formats:
// - Larva token JSON: a flat object of token names to values, as in
//   `larva-tokens/build/<brand>.json` (`COLOR_BRAND_PRIMARY`), or with
//   kebab-case or custom-property names (`color-brand-primary`,
//   `--color-brand-primary`).
// - Design Tokens Community Group format (subset): nested groups whose
//   tokens have `$value` (and optionally `$type`); a token's path joined
//   with `-` is its Larva name. `{group.token}` references are resolved
//   within the file. Composite values are not supported.
// Other JSON, including Tokens Studio's `value`/`type` objects, is rejected.

const NAMED_COLORS = new Set(
	`aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen darkslateblue darkslategray darkslategrey darkturquoise darkviolet deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green greenyellow grey honeydew hotpink indianred indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue lightslategray lightslategrey lightsteelblue lightyellow lime limegreen linen magenta maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin navajowhite navy oldlace olive olivedrab orange orangered orchid palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink plum powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue slateblue slategray slategrey snow springgreen steelblue tan teal thistle tomato turquoise violet wheat white whitesmoke yellow yellowgreen transparent`.split(
		' '
	)
);

const NUMBER = '[-+]?(?:\\d+\\.?\\d*|\\.\\d+)';
const PERCENT_OR_NUMBER = `${ NUMBER }%?`;
const COLOR_FUNCTION = new RegExp(
	`^(rgba?|hsla?)\\(\\s*${ PERCENT_OR_NUMBER }(?:deg)?\\s*(?:,\\s*${ PERCENT_OR_NUMBER }\\s*,\\s*${ PERCENT_OR_NUMBER }\\s*(?:,\\s*${ PERCENT_OR_NUMBER }\\s*)?|\\s+${ PERCENT_OR_NUMBER }\\s+${ PERCENT_OR_NUMBER }\\s*(?:\\/\\s*${ PERCENT_OR_NUMBER }\\s*)?)\\)$`,
	'i'
);
const LENGTH = new RegExp(
	`^(?:0|${ NUMBER }(px|rem|em|%|vw|vh|vmin|vmax|ch|ex))$`,
	'i'
);
const FAMILY = /^(?:"[^"\\]+"|'[^'\\]+'|[a-z_-][a-z0-9_ -]*)$/i;
const UNSAFE = /[;{}<>\\]|\/\*|url\(|var\(|expression\(/i;

function isColor( value ) {
	return (
		/^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test( value ) ||
		COLOR_FUNCTION.test( value ) ||
		NAMED_COLORS.has( value.toLowerCase() )
	);
}

function unitOf( value ) {
	return value.match( LENGTH )?.[ 1 ]?.toLowerCase() || '';
}

/**
 * Check a proposed value against the token's type.
 *
 * @param {Object} token Catalog entry (`type`, `category`, `value`).
 * @param {string} value Proposed value.
 * @return {{error?: string, warning?: string}} Result.
 */
export function validateValue( token, value ) {
	if ( '' === value ) {
		return { error: 'Empty value.' };
	}

	if ( value.length > 200 ) {
		return { error: 'Value is longer than 200 characters.' };
	}

	if ( UNSAFE.test( value ) ) {
		return {
			error: 'Values may not contain ; { } < > \\, comments, url(), var() or expression().',
		};
	}

	switch ( token.type ) {
		case 'color':
			return isColor( value )
				? {}
				: {
						error: 'Not a color: use #hex, rgb()/rgba(), hsl()/hsla() or a CSS color name.',
				  };
		case 'unit': {
			if ( ! LENGTH.test( value ) ) {
				return {
					error: 'Not a length: use a number with px, rem, em, %, vw, vh, ch or ex.',
				};
			}

			const current = unitOf( token.value );

			return current && unitOf( value ) && current !== unitOf( value )
				? {
						warning: `Unit differs from the current value (${ token.value }).`,
				  }
				: {};
		}
		case 'number':
			if ( 'font-weight' === token.category ) {
				return /^(?:[1-9]\d{0,2}|1000)$/.test( value ) &&
					Number( value ) <= 1000
					? {}
					: {
							error: 'Not a font weight: use a whole number from 1 to 1000.',
					  };
			}

			return new RegExp( `^${ NUMBER }$` ).test( value )
				? {}
				: { error: 'Not a number.' };
		case 'font-family':
			return value
				.split( ',' )
				.every( ( family ) => FAMILY.test( family.trim() ) )
				? {}
				: {
						error: 'Not a font-family list: separate names with commas and quote names that contain other characters.',
				  };
		default:
			return { error: `Unsupported token type "${ token.type }".` };
	}
}

function larvaName( key ) {
	return key.replace( /^--/, '' ).toLowerCase().replace( /_/g, '-' );
}

function isDtcgToken( node ) {
	return node && 'object' === typeof node && '$value' in node;
}

function flattenDtcg( node, trail, out, errors ) {
	Object.entries( node ).forEach( ( [ key, child ] ) => {
		if ( key.startsWith( '$' ) ) {
			return;
		}

		const path = [ ...trail, key ];

		if ( isDtcgToken( child ) ) {
			out.push( { path, node: child } );
		} else if ( child && 'object' === typeof child ) {
			flattenDtcg( child, path, out, errors );
		} else {
			errors.push( {
				path: path.join( '.' ),
				message: 'Expected a token object with $value or a group.',
			} );
		}
	} );

	return out;
}

function resolveReference( value, byPath, seen = [] ) {
	const match = 'string' === typeof value && value.match( /^\{([^{}]+)\}$/ );

	if ( ! match ) {
		return { value };
	}

	if ( seen.includes( match[ 1 ] ) ) {
		return {
			error: `Circular reference ${ [ ...seen, match[ 1 ] ].join(
				' → '
			) }.`,
		};
	}

	const target = byPath.get( match[ 1 ] );

	return target
		? resolveReference( target.$value, byPath, [ ...seen, match[ 1 ] ] )
		: { error: `Reference {${ match[ 1 ] }} is not defined in this file.` };
}

function containsKey( node, key ) {
	return (
		node &&
		'object' === typeof node &&
		Object.entries( node ).some(
			( [ name, child ] ) => name === key || containsKey( child, key )
		)
	);
}

/**
 * Read entries from parsed JSON.
 *
 * @param {*} json Parsed document.
 * @return {Object} `{ format, entries: [{ path, name, value }], errors }`.
 */
export function readTokenDocument( json ) {
	if ( ! json || 'object' !== typeof json || Array.isArray( json ) ) {
		return {
			format: null,
			entries: [],
			errors: [ { path: '', message: 'Expected a JSON object.' } ],
		};
	}

	if ( containsKey( json, '$value' ) ) {
		const errors = [];
		const tokens = flattenDtcg( json, [], [], errors );
		const byPath = new Map(
			tokens.map( ( token ) => [ token.path.join( '.' ), token.node ] )
		);
		const entries = [];

		tokens.forEach( ( { path, node } ) => {
			const resolved = resolveReference( node.$value, byPath );

			if ( resolved.error ) {
				errors.push( {
					path: path.join( '.' ),
					message: resolved.error,
				} );
			} else if (
				'string' !== typeof resolved.value &&
				'number' !== typeof resolved.value
			) {
				errors.push( {
					path: path.join( '.' ),
					message: 'Composite values are not supported.',
				} );
			} else {
				entries.push( {
					path: path.join( '.' ),
					name: larvaName( path.join( '-' ) ),
					value: String( resolved.value ).trim(),
				} );
			}
		} );

		return { format: 'dtcg', entries, errors };
	}

	const values = Object.values( json );

	if (
		values.every(
			( value ) => 'string' === typeof value || 'number' === typeof value
		)
	) {
		return {
			format: 'larva',
			entries: Object.entries( json ).map( ( [ key, value ] ) => ( {
				path: key,
				name: larvaName( key ),
				value: String( value ).trim(),
			} ) ),
			errors: [],
		};
	}

	return {
		format: null,
		entries: [],
		errors: [
			{
				path: '',
				message: containsKey( json, 'value' )
					? 'Unsupported format: tokens use "value" without "$" (for example Tokens Studio). Export Design Tokens ($value) or Larva token JSON.'
					: 'Unsupported format: expected Larva token JSON (name: value) or Design Tokens ($value).',
			},
		],
	};
}

function distance( a, b ) {
	const row = Array.from( { length: b.length + 1 }, ( _, i ) => i );

	for ( let i = 1; i <= a.length; i++ ) {
		let previous = row[ 0 ];

		row[ 0 ] = i;

		for ( let j = 1; j <= b.length; j++ ) {
			const current = row[ j ];

			row[ j ] = Math.min(
				row[ j ] + 1,
				row[ j - 1 ] + 1,
				previous + ( a[ i - 1 ] === b[ j - 1 ] ? 0 : 1 )
			);
			previous = current;
		}
	}

	return row[ b.length ];
}

function suggest( name, catalog ) {
	let best = null;

	catalog.forEach( ( token ) => {
		const d = distance( name, token.name );

		if ( d <= 3 && ( ! best || d < best.d ) ) {
			best = { d, name: token.name };
		}
	} );

	return best?.name;
}

/**
 * Parse, map and validate a token file for a brand's token set.
 *
 * @param {string}   text    File contents.
 * @param {Object[]} catalog Brand tokens (`name`, `type`, `category`, `value`).
 * @return {Object} `{ format, entries, errors, tokens, canApply }`. `tokens`
 *                  holds changed, valid values; `canApply` is false when any
 *                  entry or the document has an error.
 */
export function importTokens( text, catalog ) {
	let json;

	try {
		json = JSON.parse( text );
	} catch ( e ) {
		return {
			format: null,
			entries: [],
			errors: [ { path: '', message: `Invalid JSON: ${ e.message }` } ],
			tokens: {},
			canApply: false,
		};
	}

	const document = readTokenDocument( json );
	const byName = new Map( catalog.map( ( token ) => [ token.name, token ] ) );
	const seen = new Map();
	const tokens = {};

	const entries = document.entries.map( ( entry ) => {
		const token = byName.get( entry.name );

		if ( ! token ) {
			const suggestion = suggest( entry.name, catalog );

			return {
				...entry,
				status: 'unknown',
				message: `Not a token in this brand's set; skipped.${
					suggestion ? ` Did you mean ${ suggestion }?` : ''
				}`,
			};
		}

		if ( seen.has( entry.name ) ) {
			return {
				...entry,
				status: 'error',
				current: token.value,
				message: `Duplicate of ${ seen.get( entry.name ) }.`,
			};
		}

		seen.set( entry.name, entry.path );

		const result = validateValue( token, entry.value );

		if ( result.error ) {
			return {
				...entry,
				status: 'error',
				current: token.value,
				message: result.error,
			};
		}

		if ( entry.value === token.value ) {
			return { ...entry, status: 'unchanged', current: token.value };
		}

		tokens[ entry.name ] = entry.value;

		return {
			...entry,
			status: 'ok',
			current: token.value,
			message: result.warning,
		};
	} );

	if ( ! document.errors.length && ! entries.length ) {
		document.errors.push( { path: '', message: 'No tokens found.' } );
	}

	return {
		format: document.format,
		entries,
		errors: document.errors,
		tokens,
		canApply:
			! document.errors.length &&
			! entries.some( ( entry ) => 'error' === entry.status ) &&
			Object.keys( tokens ).length > 0,
	};
}

/**
 * Valid entries of a decoded proposal; anything else is dropped.
 *
 * @param {Object}   tokens  Values by token name.
 * @param {Object[]} catalog Brand tokens.
 * @return {{tokens: Object, rejected: string[]}} Accepted values.
 */
export function checkProposal( tokens, catalog ) {
	const byName = new Map( catalog.map( ( token ) => [ token.name, token ] ) );
	const accepted = {};
	const rejected = [];

	Object.entries( tokens ).forEach( ( [ name, value ] ) => {
		const token = byName.get( name );

		if (
			token &&
			'string' === typeof value &&
			! validateValue( token, value ).error
		) {
			accepted[ name ] = value;
		} else {
			rejected.push( name );
		}
	} );

	return { tokens: accepted, rejected };
}

// Proposals travel in Storybook globals, which accept [A-Za-z0-9 _-].
export function encodeProposal( tokens ) {
	const bytes = new TextEncoder().encode( JSON.stringify( tokens ) );
	let binary = '';

	bytes.forEach( ( byte ) => ( binary += String.fromCharCode( byte ) ) );

	return btoa( binary )
		.replace( /\+/g, '-' )
		.replace( /\//g, '_' )
		.replace( /=+$/, '' );
}

export function decodeProposal( encoded ) {
	if ( ! encoded ) {
		return {};
	}

	try {
		const binary = atob(
			encoded.replace( /-/g, '+' ).replace( /_/g, '/' )
		);
		const tokens = JSON.parse(
			new TextDecoder().decode(
				Uint8Array.from( binary, ( char ) => char.charCodeAt( 0 ) )
			)
		);

		return tokens && 'object' === typeof tokens && ! Array.isArray( tokens )
			? tokens
			: {};
	} catch ( e ) {
		return {};
	}
}

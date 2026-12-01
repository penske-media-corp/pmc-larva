// Rule keys shared by the build-time style index (PostCSS) and the browser
// (CSSOM). Browsers reserialize selectors and media queries (spacing,
// attribute quotes, `::before`), so both sides key rules on a normalized
// form plus the occurrence of that form within the stylesheet.

/* eslint-disable no-bitwise -- FNV-1a is defined on 32-bit integers. */
export function fnv1a( text ) {
	let hash = 0x811c9dc5;

	for ( let i = 0; i < text.length; i++ ) {
		hash ^= text.charCodeAt( i );
		hash = Math.imul( hash, 0x01000193 ) >>> 0;
	}

	return hash.toString( 36 );
}
/* eslint-enable no-bitwise */

export function normalizeSelector( selector ) {
	return (
		selector
			.replace( /["']/g, '' )
			// Browsers drop a universal selector before a qualifier.
			.replace( /\*(?=[:.#[])/g, '' )
			.replace( /::?(before|after|first-line|first-letter)\b/gi, '::$1' )
			.replace( /\s+/g, ' ' )
			.replace( /\s*([>+~,(])\s*/g, '$1' )
			.replace( /\s+\)/g, ')' )
			.trim()
			.toLowerCase()
	);
}

export function normalizeContext( context ) {
	return (
		context
			// Browsers serialize `@media all and (…)` as `@media (…)`.
			.replace( /@media\s+all\s+and\s*\(/gi, '@media (' )
			.replace( /\s+/g, '' )
			.toLowerCase()
	);
}

/**
 * Key rules in document order.
 *
 * @return {Function} `( context, selector ) => key`.
 */
export function createKeyer() {
	const seen = new Map();

	return ( context, selector ) => {
		const base = `${ normalizeContext( context ) }|${ normalizeSelector(
			selector
		) }`;
		const occurrence = seen.get( base ) || 0;

		seen.set( base, occurrence + 1 );
		return fnv1a( `${ base }|${ occurrence }` );
	};
}

/**
 * Stylesheet key for inline theme CSS: the hash of its trimmed text.
 *
 * @param {string} text Stylesheet text.
 * @return {string} Hash.
 */
export function sheetHash( text ) {
	return fnv1a( text.trim() );
}

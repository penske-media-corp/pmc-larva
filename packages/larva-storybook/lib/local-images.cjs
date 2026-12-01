'use strict';

/**
 * Deterministic local stand-ins for fixture image URLs.
 *
 * Fixtures point at remote images (retired `source.unsplash.com/random`,
 * Flickr, QA hosts) and rely on a WordPress lazy-load plugin to copy
 * `data-lazy-src`/`data-lazy-srcset` into `src`/`srcset`. In rendered HTML,
 * every absolute http(s) URL in an `<img>`/`<source>` image attribute is
 * replaced with a local SVG of the same dimensions, and a `data:` `src` is
 * replaced when a lazy attribute exists. Fixture files are not changed.
 */

const { createHash } = require( 'crypto' );

const IMAGE_ROUTE = '/__larva-storybook/image';
// Aspect ratio when no dimension is known: the 3:2 that Larva and theme
// fixtures pair with their Flickr images (`random/630x420`).
const DEFAULT_SIZE = { width: 630, height: 420 };
const MAX_SIDE = 4000;

const SRC_ATTRIBUTES = [ 'src', 'data-src', 'data-lazy-src' ];
const SRCSET_ATTRIBUTES = [ 'srcset', 'data-srcset', 'data-lazy-srcset' ];

function hash( string ) {
	return createHash( 'sha1' ).update( string ).digest( 'hex' ).slice( 0, 8 );
}

function isRemote( url ) {
	return /^https?:\/\//i.test( url );
}

function sizeFromUrl( url ) {
	const match =
		url.match( /\/random\/(\d+)x(\d+)/ ) ||
		url.match( /placehold\.it\/(\d+)x(\d+)/ ) ||
		url.match( /picsum\.photos\/(\d+)\/(\d+)/ ) ||
		url.match( /-(\d+)x(\d+)\.(?:jpe?g|png|gif|webp)\b/i );

	return match ? { width: +match[ 1 ], height: +match[ 2 ] } : null;
}

function parseSrcset( value ) {
	return value
		.split( /,\s*(?=https?:|\/|data:)/i )
		.map( ( candidate ) => candidate.trim() )
		.filter( Boolean )
		.map( ( candidate ) => {
			const [ url, descriptor = '' ] = candidate.split( /\s+/, 2 );
			return { url, descriptor };
		} );
}

function getAttribute( tag, name ) {
	const match = tag.match(
		new RegExp( `\\s${ name }=(["'])([^"']*)\\1`, 'i' )
	);

	return match ? match[ 2 ] : null;
}

function setAttribute( tag, name, value ) {
	return tag.replace(
		new RegExp( `(\\s${ name }=)(["'])[^"']*\\2`, 'i' ),
		`$1"${ value }"`
	);
}

function placeholderUrl( width, height, seed ) {
	return `${ IMAGE_ROUTE }/${ width }x${ height }.svg?seed=${ seed }`;
}

function imageSize( tag ) {
	const urls = [ ...SRC_ATTRIBUTES, ...SRCSET_ATTRIBUTES ].flatMap(
		( name ) => {
			const value = getAttribute( tag, name );
			return value ? parseSrcset( value ).map( ( c ) => c.url ) : [];
		}
	);

	for ( const url of urls ) {
		const size = sizeFromUrl( url );
		if ( size ) {
			return size;
		}
	}

	const width = parseInt( getAttribute( tag, 'width' ), 10 );
	const height = parseInt( getAttribute( tag, 'height' ), 10 );

	return width > 0 && height > 0 ? { width, height } : DEFAULT_SIZE;
}

function localizeTag( tag ) {
	const hasLazy = SRC_ATTRIBUTES.concat( SRCSET_ATTRIBUTES )
		.filter( ( name ) => name.startsWith( 'data-' ) )
		.some( ( name ) => null !== getAttribute( tag, name ) );
	const size = imageSize( tag );
	const originals = [];
	let result = tag;

	SRC_ATTRIBUTES.forEach( ( name ) => {
		const value = getAttribute( result, name );
		const replace =
			value &&
			( isRemote( value ) ||
				( 'src' === name && hasLazy && value.startsWith( 'data:' ) ) );

		if ( replace ) {
			const own = sizeFromUrl( value ) || size;
			originals.push( value );
			result = setAttribute(
				result,
				name,
				placeholderUrl( own.width, own.height, hash( value ) )
			);
		}
	} );

	SRCSET_ATTRIBUTES.forEach( ( name ) => {
		const value = getAttribute( result, name );

		if (
			! value ||
			! parseSrcset( value ).some( ( c ) => isRemote( c.url ) )
		) {
			return;
		}

		const candidates = parseSrcset( value ).map(
			( { url, descriptor } ) => {
				if ( ! isRemote( url ) ) {
					return [ url, descriptor ].filter( Boolean ).join( ' ' );
				}

				const widthDescriptor = descriptor.match( /^(\d+)w$/ );
				const own =
					sizeFromUrl( url ) ||
					( widthDescriptor
						? {
								width: +widthDescriptor[ 1 ],
								height: Math.round(
									( +widthDescriptor[ 1 ] * size.height ) /
										size.width
								),
						  }
						: size );

				return [
					placeholderUrl( own.width, own.height, hash( url ) ),
					descriptor,
				]
					.filter( Boolean )
					.join( ' ' );
			}
		);

		originals.push( value );
		result = setAttribute( result, name, candidates.join( ', ' ) );
	} );

	if ( ! originals.length ) {
		return { tag, substituted: false };
	}

	return {
		tag: result.replace(
			/^<(img|source)\b/i,
			`$& data-larva-storybook-image="${ hash( originals.join( ' ' ) ) }"`
		),
		substituted: true,
	};
}

function useLocalImages( html ) {
	let count = 0;
	const out = html.replace( /<(?:img|source)\b[^>]*>/gi, ( tag ) => {
		const { tag: localized, substituted } = localizeTag( tag );
		count += substituted ? 1 : 0;
		return localized;
	} );

	return { html: out, count };
}

function escapeXml( string ) {
	return String( string ).replace(
		/[<>&"]/g,
		( c ) => `&#${ c.charCodeAt( 0 ) };`
	);
}

function placeholderSvg( width, height, seed ) {
	const hue = parseInt( hash( String( seed ) ).slice( 0, 4 ), 16 ) % 360;
	const fontSize = Math.max(
		10,
		Math.round( Math.min( width, height ) / 9 )
	);
	const label = `${ width } × ${ height }`;

	return `<svg xmlns="http://www.w3.org/2000/svg" width="${ width }" height="${ height }" viewBox="0 0 ${ width } ${ height }"><rect width="100%" height="100%" fill="hsl(${ hue }, 22%, 80%)"/><path d="M0 0L${ width } ${ height }M${ width } 0L0 ${ height }" stroke="hsl(${ hue }, 18%, 70%)" stroke-width="${ Math.max(
		1,
		Math.round( fontSize / 12 )
	) }"/><text x="50%" y="50%" fill="hsl(${ hue }, 25%, 30%)" font-family="Arial, sans-serif" font-size="${ fontSize }" text-anchor="middle" dominant-baseline="middle">${ escapeXml(
		label
	) }</text><text x="50%" y="${
		50 + Math.round( ( fontSize / height ) * 100 )
	}%" fill="hsl(${ hue }, 25%, 35%)" font-family="Arial, sans-serif" font-size="${ Math.round(
		fontSize / 2.2
	) }" text-anchor="middle" dominant-baseline="middle">fixture image</text></svg>`;
}

function parseSize( width, height ) {
	const w = parseInt( width, 10 );
	const h = parseInt( height, 10 );

	return w > 0 && h > 0 && w <= MAX_SIDE && h <= MAX_SIDE
		? { width: w, height: h }
		: null;
}

module.exports = {
	IMAGE_ROUTE,
	useLocalImages,
	placeholderSvg,
	parseSize,
};

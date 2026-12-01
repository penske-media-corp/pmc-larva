// File layout shared by the static exporter and the preview. Each brand's
// files mirror its render server's URL space under `brands/<id>/`, so
// documents rendered with the `../..` prefix resolve theme assets, Larva
// builds and placeholder images relative to their own location.

export const STATIC_STYLES = [ 'theme', 'base' ];

export function brandBase( id ) {
	return `brands/${ id }`;
}

/**
 * Pre-rendered document for a story, relative to the brand base.
 *
 * @param {Object} route
 * @param {string} route.source     `larva` or `project`.
 * @param {string} route.type       Pattern type.
 * @param {string} route.name       Pattern name.
 * @param {string} route.variant    Variant.
 * @param {string} route.styles     `theme` or `base`.
 * @param {string} [route.fixtures] `patched` for preview fixture patches.
 * @return {string} Path such as `__larva/render/project--modules--x--prototype--theme.html`.
 */
export function renderFile( {
	source,
	type,
	name,
	variant,
	styles,
	fixtures,
} ) {
	const safe = ( part ) => String( part ).replace( /[^A-Za-z0-9_-]/g, '_' );
	const parts = [ source, type, name, variant ];

	if ( 'patched' === fixtures ) {
		parts.push( 'patched' );
	}

	return `__larva/render/${ [ ...parts, styles ]
		.map( safe )
		.join( '--' ) }.html`;
}

// Prefix from `__larva/render/<file>` back to the brand base.
export const RENDER_PREFIX = '../..';

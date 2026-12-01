'use strict';

/**
 * Hosts whose stylesheets only deliver web fonts. A link to one of these
 * is part of the brand's font layer rather than its theme CSS.
 */
const FONT_KIT_HOSTS = [
	/(^|\.)typekit\.net$/,
	/(^|\.)fonts\.googleapis\.com$/,
	/(^|\.)fonts\.gstatic\.com$/,
	/(^|\.)fast\.fonts\.net$/,
	/(^|\.)cloud\.typography\.com$/,
];

const STYLE_ELEMENT = /<style\b[^>]*>([\s\S]*?)<\/style>/gi;
const LINK_ELEMENT = /<link\b[^>]*>/gi;

function isFontKitLink( tag ) {
	if ( ! /\brel\s*=\s*["']?stylesheet/i.test( tag ) ) {
		return false;
	}

	const href = tag.match( /\bhref\s*=\s*["']([^"']+)["']/i );

	if ( ! href ) {
		return false;
	}

	try {
		const { hostname } = new URL( href[ 1 ], 'http://localhost' );

		return FONT_KIT_HOSTS.some( ( pattern ) => pattern.test( hostname ) );
	} catch ( e ) {
		return false;
	}
}

/**
 * Reduce a theme's preview `stylesheets` block to its font layer.
 *
 * Keeps `@font-face` rules, font-kit stylesheet links and scripts (the
 * block also stubs `window.pmc`). Removes every other CSS rule and
 * stylesheet link, which in a theme preview are its built CSS bundles.
 * This is a structural split of preview markup: it cannot tell
 * intentional brand rules from overrides, and it does not reach styles
 * set by markup, fixtures, inline attributes or JavaScript.
 *
 * @param {string} html    Rendered `stylesheets` block.
 * @param {Object} postcss PostCSS 8 module, resolved from the theme's Larva.
 * @return {{html: string, removed: Object}} Font-layer markup and a count of what was removed.
 */
function toFontLayer( html, postcss ) {
	const removed = { rules: 0, stylesheets: [] };

	const withoutThemeStyles = html.replace(
		STYLE_ELEMENT,
		( element, css ) => {
			const root = postcss.parse( css );
			const kept = [];

			root.each( ( node ) => {
				if ( 'atrule' === node.type && 'font-face' === node.name ) {
					kept.push( node.toString() );
				} else if ( 'comment' !== node.type ) {
					removed.rules++;
				}
			} );

			return kept.length
				? `<style>\n${ kept.join( '\n' ) }\n</style>`
				: '';
		}
	);

	const fontLayer = withoutThemeStyles.replace( LINK_ELEMENT, ( tag ) => {
		if ( isFontKitLink( tag ) ) {
			return tag;
		}

		const href = tag.match( /\bhref\s*=\s*["']([^"']+)["']/i );

		if ( href && /\brel\s*=\s*["']?stylesheet/i.test( tag ) ) {
			removed.stylesheets.push( href[ 1 ] );
			return '';
		}

		return tag;
	} );

	return { html: fontLayer, removed };
}

module.exports = { toFontLayer };

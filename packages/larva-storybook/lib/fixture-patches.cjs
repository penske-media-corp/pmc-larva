'use strict';

/**
 * Preview fixture patches: opt-in additions to theme fixture data that has
 * drifted from its templates, so representative pages render in Storybook.
 *
 * Patches are not theme source. Themes commit fixture data built to JSON and
 * theme PHP loads it as page data, so fixing the theme fixtures is a theme
 * change. Each patch targets one exact fixture file of one theme, lists the
 * variants it repairs, and only adds data that is missing; it never replaces
 * a value the fixture sets.
 */

const fs = require( 'fs' );
const path = require( 'path' );

const variant = ( name, variantName = 'prototype', type = '__tests__' ) => ( {
	source: 'project',
	type,
	name,
	variant: variantName,
} );

// Keyed by the theme's assets `package.json` name. A Variety patch for the
// missing `header_subscriber_controls` was withheld: it repairs none of its
// variants (see context/storybook-prototype/fixture-remediation-proposal.md).
const THEME_PATCHES = {
	'pmc-sheknows-2020': [
		{
			id: 'buy-now-price-span',
			fixture: 'modules/buy-now/buy-now.prototype.js',
			reason: 'The `single` page fixtures set `buy_now_default.price_span.c_span_text`, but the `buy-now` fixture now has `current_price` instead of `price_span`, so loading the page data fails and the page renders without it. Adds `price_span` as the same object as `current_price`, so the page data loads. The buy-now modules still do not render: the page fixtures put them on an array, whose string keys Twig does not read.',
			introducedIn:
				'8fd37c0e (2023-07-26) changed the buy-now fixture; the page fixtures were not updated.',
			// The repaired pages reach `__tests__/fixtures/after-content.html`,
			// whose Spot.IM launcher uses SheKnows' production spot.
			disableLiveComments: true,
			variants: [
				variant( 'single' ),
				variant( 'single-featured' ),
				variant( 'single-pmc_top_video' ),
			],
			apply( data ) {
				if (
					undefined !== data.price_span ||
					'object' !== typeof data.current_price ||
					null === data.current_price
				) {
					return false;
				}

				data.price_span = data.current_price;

				return true;
			},
		},
	],
};

/**
 * Patches for the theme whose assets directory is `appRoot`.
 *
 * @param {string} appRoot Theme assets directory.
 * @return {Array} Patch definitions; empty for other themes.
 */
function patchesForTheme( appRoot ) {
	const file = path.join( appRoot, 'package.json' );

	if ( ! fs.existsSync( file ) ) {
		return [];
	}

	return (
		THEME_PATCHES[ JSON.parse( fs.readFileSync( file, 'utf8' ) ).name ] ??
		[]
	);
}

/**
 * Patches that repair a requested variant.
 *
 * @param {Array}  patches Patch definitions.
 * @param {Object} route   `{ source, type, name, variant }`.
 * @return {Array} Matching patches.
 */
function patchesFor( patches, route ) {
	return patches.filter( ( patch ) =>
		patch.variants.some(
			( item ) =>
				item.source === route.source &&
				item.type === route.type &&
				item.name === route.name &&
				item.variant === route.variant
		)
	);
}

/**
 * Apply patches to the fixture modules they target, through Node's module
 * cache, before the requested fixture loads them. Call right after clearing
 * the fixture modules and load the fixture data in the same synchronous
 * step; the next request's clear discards the patched modules.
 *
 * @param {string} patternsDir Project patterns directory.
 * @param {Array}  patches     Patches from `patchesFor`.
 * @return {Array} `{ id, fixture, changed }` per patch.
 */
function applyFixturePatches( patternsDir, patches ) {
	const load = ( relative ) => require( path.join( patternsDir, relative ) );

	return patches.map( ( patch ) => ( {
		id: patch.id,
		fixture: patch.fixture,
		changed: patch.apply( load( patch.fixture ), load ),
	} ) );
}

const SPOTIM_LAUNCHER =
	/<script\b(?=[^>]*\bdata-spotim-module=(["'])spotim-launcher\1)(?=[^>]*\bsrc=(["'])https:\/\/launcher\.spot\.im\/[^"']*\2)[^>]*>\s*<\/script>/gi;

const LIVE_COMMENTS_NOTICE =
	'<p data-larva-storybook-live-comments-disabled style="margin: 0; padding: 12px; border: 1px dashed #9ca3af; font: 14px/1.5 system-ui, sans-serif; color: #374151; background: #f9fafb;">Preview: live comments are disabled. The theme loads the Spot.IM comments launcher here; this preview fixture patch removes it.</p>';

/**
 * Replace Spot.IM comments launcher scripts with a visible notice, leaving
 * the surrounding markup and every other script in place.
 *
 * @param {string} html Rendered document.
 * @return {{html: string, removed: number}} Document and launchers removed.
 */
function disableLiveComments( html ) {
	let removed = 0;
	const result = html.replace( SPOTIM_LAUNCHER, () => {
		removed++;

		return LIVE_COMMENTS_NOTICE;
	} );

	return { html: result, removed };
}

/**
 * Patch metadata for the render server index and generated stories.
 *
 * @param {Array} patches Patch definitions.
 * @return {Array} Patches without their functions.
 */
function describePatches( patches ) {
	return patches.map( ( patch ) => ( {
		id: patch.id,
		fixture: patch.fixture,
		reason: patch.reason,
		introducedIn: patch.introducedIn,
		variants: patch.variants,
		disableLiveComments: Boolean( patch.disableLiveComments ),
	} ) );
}

module.exports = {
	THEME_PATCHES,
	patchesForTheme,
	patchesFor,
	applyFixturePatches,
	describePatches,
	disableLiveComments,
};

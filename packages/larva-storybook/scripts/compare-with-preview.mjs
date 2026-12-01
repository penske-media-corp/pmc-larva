#!/usr/bin/env node
/**
 * Compare every pattern variant rendered by the Storybook render server
 * with the existing `larva server` preview for the same theme.
 *
 * Both servers must already be running from the same theme checkout.
 * For each route it compares the document head, the rendered pattern
 * markup and the trailing scripts. The existing preview's navigation and
 * documentation panels are excluded; they are preview UI, not pattern output.
 *
 * Some theme fixtures modify objects exported by other fixtures, so the
 * existing preview's output for a route can depend on the routes it served
 * before. The render server loads fixtures fresh for every request. To
 * check a mismatch, restart the preview and compare that route alone with
 * --route source/type/name/variant (repeatable).
 *
 * Usage:
 *   node scripts/compare-with-preview.mjs \
 *     --preview http://localhost:3000 --render http://127.0.0.1:6007 \
 *     [--out receipt.json] [--route project/objects/o-card/prototype]
 */

import { writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';

const { values } = parseArgs( {
	options: {
		preview: { type: 'string', default: 'http://localhost:3000' },
		render: { type: 'string', default: 'http://127.0.0.1:6007' },
		out: { type: 'string' },
		route: { type: 'string', multiple: true, default: [] },
	},
} );

const PATTERN_HEADER =
	'<header class="lrv-u-background-color-grey-light lrv-u-padding-a-1  js-LarvaUiToggle-panel">';
const DOCS_PANEL =
	'<div class="lrv-u-background-color-grey-light lrv-a-grid lrv-u-font-size-12 lrv-u-border-t-1 lrv-u-border-color-grey lrv-u-padding-a-2 js-LarvaUiToggle-panel">';
const STORYBOOK_STYLE = /<style data-larva-storybook>[\s\S]*?<\/style>/;

const normalize = ( html ) => html.replace( /\s+/g, ' ' ).trim();

function between( html, start, end, fromEnd = false ) {
	const startIndex = html.indexOf( start );
	const endIndex = fromEnd
		? html.lastIndexOf( end )
		: html.indexOf( end, startIndex );

	if ( -1 === startIndex || -1 === endIndex ) {
		return null;
	}

	return html.slice( startIndex + start.length, endIndex );
}

function previewParts( html ) {
	const afterHeader = html.slice( html.indexOf( PATTERN_HEADER ) );

	return {
		head: between( html, '<head>', '</head>' ),
		pattern: between( afterHeader, '</header>', DOCS_PANEL, true ),
		tail: between( html, '</main>', '</body>' ),
	};
}

function storybookParts( html ) {
	return {
		head: between( html, '<head>', '</head>' )?.replace(
			STORYBOOK_STYLE,
			''
		),
		pattern: between(
			html,
			'<!-- larva-storybook:pattern:start -->',
			'<!-- larva-storybook:pattern:end -->'
		),
		tail: between( html, '</main>', '</body>' ),
	};
}

function errorLine( text ) {
	const match = text.match( /Twing\w+: [^\n<]*/ );

	return match ? match[ 0 ].replace( /&quot;/g, '"' ).slice( 0, 200 ) : null;
}

const index = await (
	await fetch( `${ values.render }/__larva/index.json` )
).json();
const results = [];

for ( const [ source, types ] of Object.entries( index.patterns ) ) {
	for ( const [ type, names ] of Object.entries( types ) ) {
		for ( const [ name, variants ] of Object.entries( names ) ) {
			for ( const variant of variants ) {
				if (
					values.route.length &&
					! values.route.includes(
						`${ source }/${ type }/${ name }/${ variant }`
					)
				) {
					continue;
				}

				const slug = 'prototype' === variant ? '' : variant;
				const previewUrl = `${ values.preview }/${ source }/${ type }/${ name }/${ slug }`;
				const renderUrl = `${
					values.render
				}/__larva/render?${ new URLSearchParams( {
					source,
					type,
					name,
					variant,
				} ) }`;

				const [ previewText, renderResponse ] = await Promise.all( [
					fetch( previewUrl ).then( ( r ) => r.text() ),
					fetch( renderUrl ),
				] );
				const renderText = await renderResponse.text();
				const route = { source, type, name, variant };

				if ( previewText.startsWith( 'Cannot render template!' ) ) {
					const expected = errorLine( previewText );
					const actual = errorLine( renderText );

					results.push( {
						...route,
						outcome: 'render-error',
						match:
							500 === renderResponse.status &&
							expected === actual,
						error: expected,
						...( expected !== actual && {
							storybookStatus: renderResponse.status,
							storybookError:
								actual ||
								( renderText.includes(
									'Error getting data for'
								)
									? 'fixture data error'
									: null ),
						} ),
					} );
					continue;
				}

				const preview = previewParts( previewText );
				const storybook = storybookParts( renderText );
				const differences = [ 'head', 'pattern', 'tail' ].filter(
					( part ) =>
						null === preview[ part ] ||
						null === storybook[ part ] ||
						normalize( preview[ part ] ) !==
							normalize( storybook[ part ] )
				);
				const dataError = previewText.includes(
					'Error getting data for'
				);

				results.push( {
					...route,
					outcome: dataError ? 'data-error' : 'rendered',
					match:
						200 === renderResponse.status &&
						( dataError
							? renderText.includes( 'Error getting data for' )
							: 0 === differences.length ),
					differences,
				} );
			}
		}
	}
}

const summary = results.reduce(
	( acc, result ) => {
		acc.routes++;
		acc[ result.outcome ] = ( acc[ result.outcome ] || 0 ) + 1;
		acc[ result.match ? 'matched' : 'mismatched' ]++;
		return acc;
	},
	{ routes: 0, matched: 0, mismatched: 0 }
);

const receipt = {
	checkedAt: new Date().toISOString(),
	preview: values.preview,
	render: values.render,
	appRoot: index.appRoot,
	larva: index.larva,
	summary,
	mismatches: results.filter( ( result ) => ! result.match ),
	results,
};

if ( values.out ) {
	writeFileSync( values.out, JSON.stringify( receipt, null, '\t' ) + '\n' );
}

// eslint-disable-next-line no-console
console.log(
	JSON.stringify(
		{ summary, mismatches: receipt.mismatches.slice( 0, 20 ) },
		null,
		2
	)
);

process.exitCode = summary.mismatched ? 1 : 0;

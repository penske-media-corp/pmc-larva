// Shared by `larva-storybook` (dev) and `larva-storybook-export`: brand
// arguments, per-brand render servers and the Storybook CLI.

import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { PAGES } from './navigation.mjs';

const BRAND_LABELS = { sheknows: 'SheKnows', variety: 'Variety' };

export const packageDir = path.resolve(
	path.dirname( fileURLToPath( import.meta.url ) ),
	'..'
);

export function log( message ) {
	// eslint-disable-next-line no-console
	console.log( `[larva-storybook] ${ message }` );
}

/**
 * Brands from `--brand <id>=<assets dir>` arguments, or the `--theme`
 * directory (`pmc-variety-2020/assets` is brand `variety`).
 *
 * @param {Object} values Parsed `brand`, `theme`, `render-port` and `host`.
 * @return {Array} `{ id, label, themeDir, port, renderServerUrl }`.
 */
export function parseBrands( values ) {
	const themeBrandId = path
		.basename( path.dirname( path.resolve( values.theme ) ) )
		.replace( /^pmc-|-\d{4}$/g, '' );
	const brandArgs = values.brand.length
		? values.brand
		: [ `${ themeBrandId }=${ values.theme }` ];

	return brandArgs.map( ( arg, i ) => {
		const [ id, dir ] = arg.split( /=(.*)/s );

		if ( ! id || ! dir ) {
			throw new Error(
				`Expected --brand <id>=<assets dir>, got "${ arg }"`
			);
		}

		const port = Number( values[ 'render-port' ] ) + i;

		return {
			id,
			label: BRAND_LABELS[ id ] ?? id,
			themeDir: path.resolve( dir ),
			port,
			renderServerUrl: `http://${ values.host }:${ port }`,
		};
	} );
}

/**
 * Start child processes that stop the parent (and each other) on exit.
 *
 * @return {Object} `{ start, stopAll }`.
 */
export function createChildren() {
	const children = [];

	function stopAll( code ) {
		children.forEach(
			( child ) => null === child.exitCode && child.kill( 'SIGTERM' )
		);
		process.exit( code );
	}

	function start( label, args, options ) {
		const child = spawn( process.execPath, args, {
			stdio: 'inherit',
			...options,
		} );

		child.on( 'exit', ( code ) => {
			if ( ! child.expectedExit ) {
				log( `${ label } exited (${ code })` );
				stopAll( code ?? 1 );
			}
		} );
		children.push( child );

		return child;
	}

	process.on( 'SIGINT', () => stopAll( 0 ) );
	process.on( 'SIGTERM', () => stopAll( 0 ) );

	return { start, stopAll, children };
}

/**
 * Start a brand's render server with the theme's assets directory as its
 * working directory.
 *
 * @param {Function} start        `createChildren().start`.
 * @param {Object}   brand        Brand from `parseBrands`.
 * @param {string}   host         Listen host.
 * @param {string[]} [watchPaths] Restart on changes under these paths.
 * @return {Object} Server child process.
 */
export function startRenderServer( start, brand, host, watchPaths = [] ) {
	if ( ! existsSync( path.join( brand.themeDir, 'larva.config.js' ) ) ) {
		log(
			`No larva.config.js in ${ brand.themeDir }; Larva will use its default configuration.`
		);
	}

	return start(
		`${ brand.label } render server`,
		[
			...watchPaths
				.filter( existsSync )
				.map( ( dir ) => `--watch-path=${ dir }` ),
			path.join( packageDir, 'lib/render-server.cjs' ),
		],
		{
			cwd: brand.themeDir,
			env: {
				...process.env,
				LARVA_STORYBOOK_BRAND: brand.id,
				LARVA_STORYBOOK_RENDER_PORT: String( brand.port ),
				LARVA_STORYBOOK_HOST: host,
			},
		}
	);
}

export async function waitForRenderServer( url, timeoutMs = 60000 ) {
	const deadline = Date.now() + timeoutMs;

	while ( Date.now() < deadline ) {
		try {
			const response = await fetch( `${ url }/__larva/index.json` );

			if ( response.ok ) {
				return response.json();
			}
		} catch ( e ) {
			// Not listening yet.
		}

		await new Promise( ( resolve ) => setTimeout( resolve, 250 ) );
	}

	throw new Error( `Render server did not start at ${ url }` );
}

/**
 * The first page composition that renders for the default brand with the
 * default options. Some theme page fixtures fail in the existing preview
 * as well.
 *
 * @param {Array}    navigation `navigation.json` entries.
 * @param {Object}   brand      Default brand.
 * @param {Function} renders    `async ( ref ) => boolean` for the prototype.
 * @return {Promise<Object>} Landing story id and the pages checked.
 */
export async function findLanding( navigation, brand, renders ) {
	const checked = [];

	for ( const label of Object.keys( PAGES ) ) {
		const entry = navigation.find(
			( item ) => `Pages/${ label }` === item.title
		);
		const ref = entry?.brands[ brand.id ];

		if ( ! ref?.variants.includes( 'prototype' ) ) {
			continue;
		}

		const ok = await renders( ref );

		checked.push( { title: entry.title, brand: brand.id, renders: ok } );

		if ( ok ) {
			return { storyId: `${ entry.id }--prototype`, checked };
		}
	}

	return { storyId: null, checked };
}

export function landingModule( landing ) {
	return `// Generated by larva-storybook. Do not edit.\nexport default ${ JSON.stringify(
		landing,
		null,
		'\t'
	) };\n`;
}

export function describeLanding( landing ) {
	return `Landing story: ${ landing.storyId ?? 'none' } (${ landing.checked
		.map(
			( { title, renders } ) =>
				`${ title } ${ renders ? 'renders' : 'fails' }`
		)
		.join( ', ' ) })`;
}

export function storybookEntry() {
	const require = createRequire( import.meta.url );
	const manifest = require.resolve( 'storybook/package.json' );
	const bin = JSON.parse( readFileSync( manifest, 'utf8' ) ).bin;

	return path.join(
		path.dirname( manifest ),
		'string' === typeof bin ? bin : bin.storybook
	);
}

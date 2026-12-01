#!/usr/bin/env node
/**
 * Start a Larva Storybook for one or more themes.
 *
 * Usage:
 *   larva-storybook [--brand <id>=<assets dir> ...] [--theme <assets dir>]
 *                   [--port 6006] [--render-port 6007] [--host 127.0.0.1]
 *
 * Each brand gets its own render server, started with that theme's assets
 * directory as its working directory, on consecutive ports from
 * --render-port. Brands therefore never share Larva, Twig loaders, fixture
 * modules or asset routes. Stories are generated from all inventories, then
 * `storybook dev` runs. Without --brand, --theme (default: the current
 * directory) is the only brand. Restart to pick up added or removed
 * patterns or variants; edits to existing project patterns restart the
 * brand's render server.
 */

import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';

import { generateStories } from '../lib/generate-stories.mjs';
import {
	createChildren,
	describeLanding,
	findLanding,
	landingModule,
	log,
	packageDir,
	parseBrands,
	startRenderServer,
	storybookEntry,
	waitForRenderServer,
} from '../lib/launch.mjs';

const { values } = parseArgs( {
	options: {
		brand: { type: 'string', multiple: true, default: [] },
		theme: { type: 'string', default: process.cwd() },
		port: { type: 'string', default: '6006' },
		'render-port': { type: 'string', default: '6007' },
		host: { type: 'string', default: '127.0.0.1' },
	},
} );
const brands = parseBrands( values );
const { start } = createChildren();

for ( const brand of brands ) {
	startRenderServer( start, brand, values.host, [
		path.join( brand.themeDir, 'src/patterns' ),
		path.join( packageDir, 'templates' ),
		path.join( packageDir, 'lib' ),
	] );
}

for ( const brand of brands ) {
	brand.index = await waitForRenderServer( brand.renderServerUrl );
	log(
		`${ brand.label }: ${ brand.renderServerUrl } from ${ brand.index.appRoot } (Larva ${ brand.index.larva.version })`
	);
}

const generatedDir = path.join( packageDir, 'generated' );
const counts = generateStories( brands, generatedDir );

log(
	`${ counts.stories } stories in ${
		counts.entries
	} sidebar entries for ${ brands
		.map( ( brand ) => brand.label )
		.join( ', ' ) }`
);

const landing = await findLanding(
	JSON.parse(
		readFileSync( path.join( generatedDir, 'navigation.json' ), 'utf8' )
	),
	brands[ 0 ],
	async ( ref ) => {
		const query = new URLSearchParams( {
			source: ref.source,
			type: ref.type,
			name: ref.name,
			variant: 'prototype',
			assets: 'theme-build',
			shell: 'theme',
			images: 'local',
		} );
		const response = await fetch(
			`${ brands[ 0 ].renderServerUrl }/__larva/render?${ query }`
		);
		const html = await response.text();

		return response.ok && ! html.includes( 'data-larva-storybook-error' );
	}
);

writeFileSync(
	path.join( generatedDir, 'landing.js' ),
	landingModule( landing )
);
log( describeLanding( landing ) );

start(
	'storybook',
	[
		storybookEntry(),
		'dev',
		'--ci',
		'-p',
		values.port,
		'--host',
		values.host,
		'-c',
		path.join( packageDir, '.storybook' ),
	],
	{ cwd: packageDir }
);

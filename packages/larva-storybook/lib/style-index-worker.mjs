// Writes the style index for the theme in the working directory:
// `node style-index-worker.mjs <out.json>`. Run in a child process because
// per-token compiled-use detection rebuilds the theme's Sass once per token.
import { createRequire } from 'node:module';
import { mkdirSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import * as keys from './css-keys.mjs';

const require = createRequire( import.meta.url );
const { createThemeCss } = require( './theme-css.cjs' );

const out = process.argv[ 2 ];
const appRoot = process.cwd();
const manifest = require.resolve( '@penskemediacorp/larva/package.json', {
	paths: [ appRoot ],
} );
const larva = { require: createRequire( manifest ) };
const themeCss = createThemeCss( {
	appRoot,
	larva,
	postcss: larva.require( 'postcss' ),
	workDir: path.join(
		path.dirname( out ),
		'work',
		path.basename( out, '.json' )
	),
} );
const started = Date.now();
const index = themeCss.styleIndex( keys );

index.generatedMs = Date.now() - started;
mkdirSync( path.dirname( out ), { recursive: true } );
writeFileSync( `${ out }.tmp`, JSON.stringify( index ) );
renameSync( `${ out }.tmp`, out );

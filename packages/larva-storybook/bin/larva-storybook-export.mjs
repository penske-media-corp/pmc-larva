#!/usr/bin/env node
/**
 * Export a static Larva Storybook for one or more themes.
 *
 * Usage:
 *   larva-storybook-export --brand <id>=<assets dir> [...] --out <dir>
 *                          [--render-port 6107] [--host 127.0.0.1]
 *
 * Writes `<out>/site`, which works from any path prefix (every URL is
 * relative), and `<out>/export-manifest.json`. Each brand's render server
 * pre-renders every story variant with theme and Larva base styles, using
 * the default diagnostics (theme build assets, theme shell, local
 * placeholder images). Documents, the theme and Larva files they reference,
 * placeholder images and the style index are written under
 * `site/brands/<id>/`, mirroring the render server's URL space. Token
 * proposals and theme-style switches run in the browser. Diagnostic
 * variants other than the defaults need the dev server and are not
 * exported. Neither preview rebuilds theme Sass with proposed tokens.
 */

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
	cpSync,
	existsSync,
	mkdirSync,
	readFileSync,
	readdirSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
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
import {
	RENDER_PREFIX,
	STATIC_STYLES,
	brandBase,
	renderFile,
} from '../lib/static-paths.mjs';

const require = createRequire( import.meta.url );
const { placeholderSvg } = require( '../lib/local-images.cjs' );

const { values } = parseArgs( {
	options: {
		brand: { type: 'string', multiple: true, default: [] },
		theme: { type: 'string', default: process.cwd() },
		out: { type: 'string' },
		'render-port': { type: 'string', default: '6107' },
		host: { type: 'string', default: '127.0.0.1' },
	},
} );

if ( ! values.out ) {
	throw new Error( 'Expected --out <dir>' );
}

const outDir = path.resolve( values.out );
const siteDir = path.join( outDir, 'site' );
const workDir = path.join( packageDir, '.cache/export-work' );
const brands = parseBrands( values );
const { start, children } = createChildren();
const startedAt = new Date();

// URLs the render server emits under the `../..` prefix.
const PREFIXED = new RegExp(
	`${ RENDER_PREFIX.replace(
		/\./g,
		'\\.'
	) }/((?:assets|__theme-build|__larva-storybook)/(?:\\\\.|[^"'\\s)?#,\\\\])+)(\\?[^"'\\s)#,]*)?`,
	'g'
);
const PLACEHOLDER = /^__larva-storybook\/image\/(\d+)x(\d+)\.svg$/;
const CSS_URL = /url\(\s*(['"]?)([^'")]+)\1\s*\)|@import\s+(['"])([^'"]+)\3/g;

const DEFAULT_QUERY = {
	assets: 'theme-build',
	shell: 'theme',
	images: 'local',
};

function sha256( data ) {
	return createHash( 'sha256' ).update( data ).digest( 'hex' );
}

function write( file, data ) {
	mkdirSync( path.dirname( file ), { recursive: true } );
	writeFileSync( file, data );
}

// Local paths in rendered error messages, longest first.
const LOCAL_PATHS = [
	...brands.map( ( brand ) => [ `${ brand.themeDir }/`, '' ] ),
	[ `${ packageDir }/`, 'larva-storybook/' ],
	[ os.homedir(), '~' ],
].sort( ( a, b ) => b[ 0 ].length - a[ 0 ].length );

function sanitize( text ) {
	return LOCAL_PATHS.reduce(
		( result, [ from, to ] ) => result.split( from ).join( to ),
		text
	);
}

function unescapeUrl( raw ) {
	const unescaped = raw.replace( /\\(.)/g, '$1' );

	try {
		return decodeURI( unescaped );
	} catch ( e ) {
		return unescaped;
	}
}

function gitState( dir ) {
	try {
		const git = ( ...args ) =>
			execFileSync( 'git', [ '-C', dir, ...args ], {
				encoding: 'utf8',
			} ).trim();

		return {
			repository: path.basename( git( 'rev-parse', '--show-toplevel' ) ),
			commit: git( 'rev-parse', 'HEAD' ),
			uncommittedChanges: '' !== git( 'status', '--porcelain' ),
		};
	} catch ( e ) {
		return null;
	}
}

function stageConfig() {
	rmSync( workDir, { recursive: true, force: true } );
	mkdirSync( workDir, { recursive: true } );
	cpSync(
		path.join( packageDir, '.storybook' ),
		path.join( workDir, '.storybook' ),
		{ recursive: true }
	);
	symlinkSync(
		path.join( packageDir, 'lib' ),
		path.join( workDir, 'lib' ),
		'dir'
	);
}

/**
 * Render every story document for a brand, sequentially (fixture modules
 * are shared per render server process).
 *
 * @param {Object} brand      Brand with `index`.
 * @param {Array}  navigation `navigation.json` entries.
 * @return {Promise<Object>} Results and referenced files.
 */
async function renderBrand( brand, navigation ) {
	const brandDir = path.join( workDir, 'brands', brandBase( brand.id ) );
	const documents = [];
	const references = new Map();

	for ( const entry of navigation ) {
		const ref = entry.brands[ brand.id ];

		if ( ! ref ) {
			continue;
		}

		const routes = ref.variants.flatMap( ( variant ) =>
			[
				undefined,
				...( ref.patchedVariants?.includes( variant )
					? [ 'patched' ]
					: [] ),
			].flatMap( ( fixtures ) =>
				STATIC_STYLES.map( ( styles ) => ( {
					...ref,
					variant,
					styles,
					fixtures,
				} ) )
			)
		);

		for ( const route of routes ) {
			const { variant, styles, fixtures } = route;
			const query = new URLSearchParams( {
				source: ref.source,
				type: ref.type,
				name: ref.name,
				variant,
				...( 'base' === styles ? { styles } : {} ),
				...DEFAULT_QUERY,
				...( fixtures ? { fixtures } : {} ),
			} );
			const response = await fetch(
				`${ brand.renderServerUrl }/__larva/render?${ query }`,
				{ headers: { 'x-larva-storybook-prefix': RENDER_PREFIX } }
			);
			let html = sanitize( await response.text() );
			const error =
				! response.ok || html.includes( 'data-larva-storybook-error' );

			html = html.replace( PREFIXED, ( match, raw, search = '' ) => {
				const file = unescapeUrl( raw );
				const image = file.match( PLACEHOLDER );

				if ( image ) {
					const seed = new URLSearchParams( search ).get( 'seed' );
					const name = `__larva-storybook/image/${ image[ 1 ] }x${
						image[ 2 ]
					}${
						seed
							? `-${ seed.replace( /[^A-Za-z0-9_-]/g, '_' ) }`
							: ''
					}.svg`;

					references.set( name, {
						placeholder: [ image[ 1 ], image[ 2 ], seed ],
					} );
					return `${ RENDER_PREFIX }/${ name }`;
				}

				if ( ! references.has( file ) ) {
					references.set( file, { from: renderFile( route ) } );
				}

				return match;
			} );

			const patch = response.headers.get(
				'x-larva-storybook-fixture-patch'
			);

			write( path.join( brandDir, renderFile( route ) ), html );
			documents.push( {
				file: renderFile( route ),
				status: response.status,
				...( fixtures
					? {
							fixturePatch: patch ? JSON.parse( patch ) : null,
							liveCommentsRemoved: Number(
								response.headers.get(
									'x-larva-storybook-live-comments-removed'
								) ?? 0
							),
					  }
					: {} ),
				error: error
					? html
							.replace( /<[^>]+>/g, '' )
							.trim()
							.split( '\n' )
							.filter( Boolean )
							.slice( -1 )[ 0 ]
							?.slice( 0, 300 ) ?? 'error'
					: null,
			} );

			if ( 0 === documents.length % 200 ) {
				log( `${ brand.label }: ${ documents.length } documents` );
			}
		}
	}

	return { brandDir, documents, references };
}

/**
 * Copy referenced files from the render server, following CSS `url()` and
 * `@import` references.
 *
 * @param {Object} brand               Brand.
 * @param {Object} rendered            `renderBrand` result.
 * @param {string} rendered.brandDir   Brand output directory.
 * @param {Map}    rendered.references Referenced files.
 * @return {Promise<Object>} Asset results.
 */
async function copyAssets( brand, { brandDir, references } ) {
	const queue = [ ...references.entries() ];
	const seen = new Set( references.keys() );
	const missing = [];
	const external = new Set();
	const rootRelative = new Set();
	let placeholders = 0;
	let files = 0;

	while ( queue.length ) {
		const [ file, info ] = queue.shift();
		const target = path.join( brandDir, file );

		if ( info.placeholder ) {
			const [ width, height, seed ] = info.placeholder;

			write(
				target,
				placeholderSvg( Number( width ), Number( height ), seed )
			);
			placeholders++;
			continue;
		}

		// A directory prefix such as `__theme-build/theme`, not a file.
		if ( ! path.extname( file ) ) {
			continue;
		}

		const response = await fetch(
			`${ brand.renderServerUrl }/${ encodeURI( file ) }`
		);

		if ( ! response.ok ) {
			missing.push( { file, status: response.status, from: info.from } );
			continue;
		}

		const body = Buffer.from( await response.arrayBuffer() );

		write( target, body );
		files++;

		if ( ! file.endsWith( '.css' ) ) {
			continue;
		}

		for ( const match of body.toString( 'utf8' ).matchAll( CSS_URL ) ) {
			const url = ( match[ 2 ] ?? match[ 4 ] ).trim();

			if ( /^(data:|#)/.test( url ) ) {
				continue;
			}

			if ( /^(https?:)?\/\//.test( url ) ) {
				external.add( url );
				continue;
			}

			if ( url.startsWith( '/' ) ) {
				rootRelative.add( `${ file }: ${ url }` );
				continue;
			}

			const resolved = unescapeUrl(
				new URL(
					url,
					`http://x/${ encodeURI( file ) }`
				).pathname.slice( 1 )
			);

			if ( ! seen.has( resolved ) ) {
				seen.add( resolved );
				queue.push( [ resolved, { from: file } ] );
			}
		}
	}

	// Theme scripts load SVG sprites from `pmc_common_urls.current_theme_uri`.
	const sprites = path.join( brand.themeDir, 'build/svg' );

	if ( references.has( '__theme-build/theme' ) && existsSync( sprites ) ) {
		cpSync(
			sprites,
			path.join( brandDir, '__theme-build/theme/assets/build/svg' ),
			{
				recursive: true,
			}
		);
	}

	return {
		files,
		placeholders,
		missing,
		external: [ ...external ].sort(),
		rootRelative: [ ...rootRelative ].sort(),
	};
}

async function styleIndex( brand, brandDir, timeoutMs = 600000 ) {
	const deadline = Date.now() + timeoutMs;

	while ( Date.now() < deadline ) {
		const response = await fetch(
			`${ brand.renderServerUrl }/__larva/style-index.json`
		);

		if ( 200 === response.status ) {
			const text = await response.text();

			write( path.join( brandDir, '__larva/style-index.json' ), text );
			return JSON.parse( text );
		}

		if ( 202 !== response.status ) {
			return { error: ( await response.json() ).error };
		}

		await new Promise( ( resolve ) => setTimeout( resolve, 2000 ) );
	}

	return { error: 'Timed out' };
}

function escapeHtml( text ) {
	return String( text )
		.replace( /&/g, '&amp;' )
		.replace( /</g, '&lt;' )
		.replace( />/g, '&gt;' )
		.replace( /"/g, '&quot;' );
}

/**
 * Links to every pre-rendered document, for hosts that refuse framing
 * (X-Frame-Options DENY or frame-ancestors 'none' also block Storybook's
 * same-origin preview iframe). No toolbar or panels.
 *
 * @return {string} HTML.
 */
function documentsPage() {
	const sections = brands.map( ( brand ) => {
		const errors = new Set(
			rendered[ brand.id ].documents
				.filter( ( doc ) => doc.error )
				.map( ( doc ) => doc.file )
		);
		const rows = navigation
			.filter( ( entry ) => entry.brands[ brand.id ] )
			.map( ( entry ) => {
				const ref = entry.brands[ brand.id ];
				const links = ref.variants.flatMap( ( variant ) => {
					const item = ( fixtures, label ) => {
						const link = ( styles, text ) => {
							const file = renderFile( {
								...ref,
								variant,
								styles,
								fixtures,
							} );

							return `<a href="${ brandBase(
								brand.id
							) }/${ file }">${ text }</a>${
								errors.has( file ) ? ' (render error)' : ''
							}`;
						};

						return `<li>${ escapeHtml( label ) }: ${ link(
							'theme',
							'theme styles'
						) } · ${ link( 'base', 'Larva base styles' ) }</li>`;
					};

					return [
						item( undefined, variant ),
						...( ref.patchedVariants?.includes( variant )
							? [
									item(
										'patched',
										`${ variant } (preview fixture patch, not in theme source)`
									),
							  ]
							: [] ),
					];
				} );

				return `<li>${ escapeHtml( entry.title ) }<ul>${ links.join(
					''
				) }</ul></li>`;
			} );

		return `<section><h2>${ escapeHtml(
			brand.label
		) }</h2><ul>${ rows.join( '' ) }</ul></section>`;
	} );

	return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Larva Storybook documents</title><style>body{font:14px/1.5 system-ui,sans-serif;margin:2rem;color:#1f2937}h2{margin-top:2rem}ul ul{margin:.25rem 0 .75rem}</style></head><body><h1>Larva Storybook documents</h1><p>Every pre-rendered pattern document, opened directly. Use <a href="index.html">the Storybook</a> for brand switching, viewports, token import and theme-style switches; it needs a host that allows same-origin framing.</p>${ sections.join(
		''
	) }</body></html>\n`;
}

function run( label, args, options ) {
	return new Promise( ( resolve, reject ) => {
		const child = start( label, args, options );

		child.expectedExit = true;
		child.on( 'exit', ( code ) =>
			0 === code
				? resolve()
				: reject( new Error( `${ label } exited (${ code })` ) )
		);
	} );
}

function listFiles( dir, base = dir ) {
	return readdirSync( dir, { withFileTypes: true } ).flatMap( ( entry ) => {
		const file = path.join( dir, entry.name );

		return entry.isDirectory()
			? listFiles( file, base )
			: [ path.relative( base, file ).split( path.sep ).join( '/' ) ];
	} );
}

const TEXT = /\.(html|js|mjs|css|json|svg|txt|md|xml)$/;
const BLOCKING = [
	[
		'home directory',
		new RegExp( os.homedir().replace( /[.*+?^${}()|[\]\\]/g, '\\$&' ) ),
	],
	[
		'machine path',
		/\/Users\/[A-Za-z0-9._-]+\/|\/home\/[a-z][a-z0-9_-]*\/|\/private\/var\/|\/var\/folders\//,
	],
	[ 'AWS access key', /\bAKIA[0-9A-Z]{16}\b/ ],
	[ 'private key', /-----BEGIN [A-Z ]*PRIVATE KEY-----/ ],
	[ 'GitHub token', /\b(ghp|gho|ghs|github_pat)_[A-Za-z0-9_]{20,}/ ],
	[ 'Slack token', /\bxox[abposr]-[A-Za-z0-9-]{10,}/ ],
	[ 'API key', /\bsk-[A-Za-z0-9]{32,}\b|\bAIza[0-9A-Za-z_-]{35}\b/ ],
];
const NOTED = [
	[ 'loopback host', /\b127\.0\.0\.1\b|\blocalhost\b/ ],
	[ 'node_modules path', /node_modules\// ],
];

function scan( files ) {
	const blocking = [];
	const noted = {};

	for ( const file of files.filter( ( name ) => TEXT.test( name ) ) ) {
		const text = readFileSync( path.join( siteDir, file ), 'utf8' );

		BLOCKING.forEach( ( [ label, pattern ] ) => {
			if ( pattern.test( text ) ) {
				blocking.push( { file, finding: label } );
			}
		} );
		NOTED.forEach( ( [ label, pattern ] ) => {
			if ( pattern.test( text ) ) {
				( noted[ label ] ??= [] ).push( file );
			}
		} );
	}

	return { blocking, noted };
}

// Render servers without file watching, on ports apart from the dev ones.
for ( const brand of brands ) {
	startRenderServer( start, brand, values.host );
}

for ( const brand of brands ) {
	brand.index = await waitForRenderServer( brand.renderServerUrl );
	log( `${ brand.label }: Larva ${ brand.index.larva.version }` );
}

stageConfig();

const generatedDir = path.join( workDir, 'generated' );
const counts = generateStories( brands, generatedDir, { mode: 'static' } );
const navigation = JSON.parse(
	readFileSync( path.join( generatedDir, 'navigation.json' ), 'utf8' )
);

log( `${ counts.stories } stories in ${ counts.entries } sidebar entries` );

const rendered = Object.fromEntries(
	await Promise.all(
		brands.map( async ( brand ) => [
			brand.id,
			await renderBrand( brand, navigation ),
		] )
	)
);
const assets = {};
const indexes = {};

for ( const brand of brands ) {
	assets[ brand.id ] = await copyAssets( brand, rendered[ brand.id ] );
	indexes[ brand.id ] = await styleIndex(
		brand,
		rendered[ brand.id ].brandDir
	);
	log(
		`${ brand.label }: ${
			rendered[ brand.id ].documents.length
		} documents, ${ assets[ brand.id ].files } files, ${
			assets[ brand.id ].placeholders
		} placeholders, ${ assets[ brand.id ].missing.length } missing`
	);
}

const [ defaultBrand ] = brands;
const landing = await findLanding( navigation, defaultBrand, async ( ref ) => {
	const file = renderFile( {
		...ref,
		variant: 'prototype',
		styles: 'theme',
	} );

	return rendered[ defaultBrand.id ].documents.some(
		( doc ) => doc.file === file && ! doc.error
	);
} );

writeFileSync(
	path.join( generatedDir, 'landing.js' ),
	landingModule( landing )
);
log( describeLanding( landing ) );

for ( const child of children ) {
	child.expectedExit = true;
	child.kill( 'SIGTERM' );
}

rmSync( siteDir, { recursive: true, force: true } );
await run(
	'storybook build',
	[
		storybookEntry(),
		'build',
		'--quiet',
		'--disable-telemetry',
		'-c',
		path.join( workDir, '.storybook' ),
		'-o',
		siteDir,
	],
	{ cwd: packageDir }
);
// Storybook's telemetry metadata; the static site does not read it.
rmSync( path.join( siteDir, 'project.json' ), { force: true } );
cpSync( path.join( workDir, 'brands' ), siteDir, { recursive: true } );
write( path.join( siteDir, 'documents.html' ), documentsPage() );

const sourceMaps = listFiles( siteDir ).filter( ( file ) =>
	file.endsWith( '.map' )
);

sourceMaps.forEach( ( file ) => rmSync( path.join( siteDir, file ) ) );

const files = listFiles( siteDir ).sort();
const fileEntries = files.map( ( file ) => {
	const data = readFileSync( path.join( siteDir, file ) );

	return { path: file, bytes: data.length, sha256: sha256( data ) };
} );
const digest = sha256(
	fileEntries
		.map( ( entry ) => `${ entry.path } ${ entry.sha256 }` )
		.join( '\n' )
).slice( 0, 8 );
const buildId = `${ startedAt.toISOString().slice( 0, 10 ) }-${ digest }`;
const findings = scan( files );

const manifest = {
	buildId,
	createdAt: startedAt.toISOString(),
	site: 'site/',
	suggestedPrefix: `demos/pmc-design-refresh/storybook/${ buildId }/`,
	entry: 'index.html',
	framing:
		"Storybook shows stories in same-origin iframes, so X-Frame-Options DENY or CSP frame-ancestors 'none' leave its canvas empty; SAMEORIGIN or frame-ancestors 'self' work. documents.html links every document for top-level viewing without controls.",
	fallback: 'documents.html',
	storybook: counts,
	landing,
	larvaStorybook: gitState( packageDir ),
	options: {
		...DEFAULT_QUERY,
		styles: STATIC_STYLES,
		notExported:
			'Token-set and diagnostic variants other than the defaults need the dev server. Neither the dev server nor the export rebuilds theme Sass with proposed tokens: compiled values change only through theme source and the normal theme build. Compiled-use counts in the Tokens panel were computed when the export was built, from analysis rebuilds with sentinel values, not proposed ones.',
	},
	brands: brands.map( ( brand ) => {
		const { documents } = rendered[ brand.id ];
		const index = indexes[ brand.id ];

		return {
			id: brand.id,
			label: brand.label,
			theme: gitState( brand.themeDir ),
			larvaVersion: brand.index.larva.version,
			documents: documents.length,
			renderErrors: documents.filter( ( doc ) => doc.error ),
			fixturePatches: {
				definitions: brand.index.fixturePatches ?? [],
				documents: documents.filter( ( doc ) => 'fixturePatch' in doc ),
			},
			assets: assets[ brand.id ],
			styleIndex: index.error
				? { error: index.error }
				: {
						tokenSet: index.tokenSet,
						verification: index.verification,
						tokens: index.tokens.length,
				  },
		};
	} ),
	scan: { ...findings, sourceMapsRemoved: sourceMaps },
	totals: {
		files: fileEntries.length,
		bytes: fileEntries.reduce( ( sum, entry ) => sum + entry.bytes, 0 ),
	},
	files: fileEntries,
};

write(
	path.join( outDir, 'export-manifest.json' ),
	JSON.stringify( manifest, null, '\t' ) + '\n'
);
log(
	`${ buildId }: ${ manifest.totals.files } files, ${ (
		manifest.totals.bytes /
		1024 /
		1024
	).toFixed( 1 ) } MB in ${ siteDir }`
);

if ( findings.blocking.length ) {
	log(
		`Blocking scan findings: ${ findings.blocking
			.map( ( { file, finding } ) => `${ file } (${ finding })` )
			.join( ', ' ) }`
	);
	process.exit( 1 );
}

process.exit( 0 );

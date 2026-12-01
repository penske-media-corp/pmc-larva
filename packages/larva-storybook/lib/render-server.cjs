'use strict';

/**
 * Larva Storybook render server.
 *
 * Run with the theme's assets directory as the working directory, like
 * `larva server`: Larva's configuration loader and most theme
 * `larva.config.js` paths resolve from `process.cwd()`. Larva, Twing and
 * Express are loaded from the theme's installed `@penskemediacorp/larva`
 * so the preview uses the theme's own dependency versions.
 */

const fs = require( 'fs' );
const path = require( 'path' );
const { createRequire } = require( 'module' );

const { toFontLayer } = require( './style-layers.cjs' );
const {
	IMAGE_ROUTE,
	useLocalImages,
	placeholderSvg,
	parseSize,
} = require( './local-images.cjs' );
const {
	patchesForTheme,
	patchesFor,
	applyFixturePatches,
	describePatches,
	disableLiveComments,
} = require( './fixture-patches.cjs' );

const TEMPLATES_DIR = path.join( __dirname, '../templates' );

// Request keys that select the story; everything else is passed to
// templates as `query`, matching the existing preview's `req.query`.
const ROUTING_KEYS = [
	'source',
	'type',
	'name',
	'variant',
	'styles',
	'assets',
	'shell',
	'images',
	'fixtures',
];

function resolveLarva( appRoot ) {
	const manifest = require.resolve( '@penskemediacorp/larva/package.json', {
		paths: [ appRoot ],
	} );

	return {
		dir: path.dirname( manifest ),
		version: require( manifest ).version,
		require: createRequire( manifest ),
	};
}

/**
 * Twing environment equivalent to `larva/lib/server.js`: project-first
 * lookup, `@larva`/`@project` namespaces, the `markdown` and `markup`
 * filters, and `wp_action` rendering as an empty string.
 *
 * @param {Object}  larva         Resolved Larva package.
 * @param {Object}  patternConfig Larva `patterns` configuration.
 * @param {boolean} themeShell    Resolve `@larva/base.html` to the
 *                                theme-blocks-only shell.
 */
function createTwing( larva, patternConfig, themeShell = false ) {
	const {
		TwingEnvironment,
		TwingLoaderFilesystem,
		TwingFilter,
		TwingFunction,
	} = larva.require( 'twing' );
	const { marked } = larva.require( 'marked' );
	const getPatternPathsToLoad = larva.require(
		'./lib/utils/getPatternPathsToLoad'
	);

	const loader = new TwingLoaderFilesystem(
		getPatternPathsToLoad( patternConfig )
	);

	loader.addPath( patternConfig.larvaPatternsDir, 'larva' );

	if ( themeShell ) {
		loader.prependPath(
			path.join( TEMPLATES_DIR, 'theme-shell' ),
			'larva'
		);
	}

	if ( fs.existsSync( patternConfig.projectPatternsDir ) ) {
		loader.addPath( patternConfig.projectPatternsDir, 'project' );
	}

	loader.addPath( TEMPLATES_DIR, 'storybook' );

	const twing = new TwingEnvironment( loader, { debug: true } );

	twing.addFilter(
		new TwingFilter( 'markdown', ( string ) =>
			Promise.resolve( string ? marked( string ) : '' )
		)
	);
	twing.addFilter(
		new TwingFilter(
			'markup',
			( string ) => Promise.resolve( string ),
			{},
			{ is_safe: [ 'html' ] }
		)
	);
	twing.addFunction(
		new TwingFunction( 'wp_action', () => Promise.resolve( '' ) )
	);

	return twing;
}

/**
 * Remove cached fixture modules under the pattern directories. Some theme
 * fixtures modify objects exported by other fixtures, so with a shared
 * module cache a render would depend on which patterns were rendered before
 * it. Clearing the cache makes every request render as in a new process.
 *
 * @param {string[]} dirs Pattern directories.
 */
function clearFixtureModules( dirs ) {
	const prefixes = dirs.filter( Boolean ).map( ( dir ) => dir + path.sep );

	Object.keys( require.cache )
		.filter( ( file ) =>
			prefixes.some( ( prefix ) => file.startsWith( prefix ) )
		)
		.forEach( ( file ) => delete require.cache[ file ] );
}

function listTokenSets( assetsPath ) {
	const tokensDir = path.join( assetsPath, 'build/tokens' );

	if ( ! fs.existsSync( tokensDir ) ) {
		return [];
	}

	return fs
		.readdirSync( tokensDir )
		.filter( ( file ) => file.endsWith( '.custom-properties.css' ) )
		.map( ( file ) => file.replace( '.custom-properties.css', '' ) )
		.sort();
}

function escapeHtml( string ) {
	return String( string )
		.replace( /&/g, '&amp;' )
		.replace( /</g, '&lt;' )
		.replace( />/g, '&gt;' );
}

// WordPress provides `pmc_common_urls.current_theme_uri`; theme scripts
// append `/assets/build/...` to it (for example, the SVG sprite).
const THEME_URI = '/__theme-build/theme';

// The theme's own installed Larva build, for the base style layer only.
const LARVA_BUILD = '/__larva-storybook/larva-build';

/**
 * Token stylesheet for the document. The theme's configured brand (or a
 * `tokens` experiment) links through `/assets` as the existing preview
 * does. Themes without a configured brand link no tokens, except in the
 * base layer, which uses the Larva token set named after the Storybook
 * brand id when the theme's Larva provides one.
 *
 * @param {Object} options
 * @param {string} options.tokens   Token set from config or query.
 * @param {string} options.styles   Style layer.
 * @param {string} options.brandId  Storybook brand id.
 * @param {string} options.larvaDir Theme's installed Larva directory.
 * @return {?string} Stylesheet URL.
 */
function tokensHref( { tokens, styles, brandId, larvaDir } ) {
	if ( tokens ) {
		return `/assets/build/tokens/${ tokens }.custom-properties.css`;
	}

	const file = `tokens/${ brandId }.custom-properties.css`;

	if (
		'base' === styles &&
		brandId &&
		fs.existsSync( path.join( larvaDir, 'build', file ) )
	) {
		return `${ LARVA_BUILD }/${ file }`;
	}

	return null;
}

function useThemeBuildAssets( html ) {
	return html
		.replace(
			/(\s(?:href|src)=["'])\/assets\/build\//g,
			'$1/__theme-build/build/'
		)
		.replace(
			/<head(\s[^>]*)?>/i,
			( head ) =>
				`${ head }<script data-larva-storybook>window.pmc_common_urls = window.pmc_common_urls || { current_theme_uri: '${ THEME_URI }' };</script>`
		);
}

// Root-relative URLs the render server emits or serves.
const SERVED_PATHS = /(["'(\s,])\/(assets|__theme-build|__larva-storybook)\//g;
const PREFIX = /^(?:(?:\/[A-Za-z0-9_-]+)+|\.\.(?:\/\.\.)*)$/;

/**
 * Serve the document under a path prefix: Storybook's same-origin proxy
 * (`/__brands/<id>`) or a static export's relative path (`../..`).
 *
 * @param {string} html   Document.
 * @param {string} prefix Validated prefix.
 * @return {string} Document.
 */
function prefixServedUrls( html, prefix ) {
	return html.replace( SERVED_PATHS, `$1${ prefix }/$2/` );
}

const STYLE_INDEX_DIR = path.join( __dirname, '../.cache/style-index' );

function styleIndexLoader( { appRoot, larva, postcss, brandId } ) {
	const { createThemeCss } = require( './theme-css.cjs' );
	let state = null;

	return () => {
		if ( 'ready' === state?.status && ! fs.existsSync( state.file ) ) {
			state = null;
		}

		if ( state ) {
			return state;
		}

		let file;

		try {
			const key = createThemeCss( {
				appRoot,
				larva,
				postcss,
				workDir: STYLE_INDEX_DIR,
			} ).cacheKey();

			file = path.join(
				STYLE_INDEX_DIR,
				`${ brandId || 'theme' }-${ key }.json`
			);
		} catch ( e ) {
			state = { status: 'unavailable', error: e.message };
			return state;
		}

		if ( fs.existsSync( file ) ) {
			state = { status: 'ready', file };
			return state;
		}

		state = { status: 'pending', startedAt: Date.now() };

		const { spawn } = require( 'child_process' );
		const worker = spawn(
			process.execPath,
			[ path.join( __dirname, 'style-index-worker.mjs' ), file ],
			{ cwd: appRoot, stdio: [ 'ignore', 'ignore', 'pipe' ] }
		);
		let stderr = '';

		worker.stderr.on( 'data', ( chunk ) => ( stderr += chunk ) );
		worker.on( 'exit', ( code ) => {
			state =
				0 === code && fs.existsSync( file )
					? { status: 'ready', file }
					: {
							status: 'unavailable',
							error: stderr.trim().split( '\n' ).pop(),
					  };
		} );

		return state;
	};
}

/**
 * @param {Object}  [options]
 * @param {boolean} [options.warmStyleIndex] Start building the style index.
 * @param {Array}   [options.fixturePatches] Preview fixture patches; the
 *                                           theme's by default. Tests pass
 *                                           patches for Larva's fixture
 *                                           project, which has none.
 */
function createRenderServer( {
	warmStyleIndex = false,
	fixturePatches = patchesForTheme( process.cwd() ),
} = {} ) {
	const appRoot = process.cwd();
	const brandId = process.env.LARVA_STORYBOOK_BRAND || null;
	const larva = resolveLarva( appRoot );
	const express = larva.require( 'express' );
	const postcss = larva.require( 'postcss' );
	const getAppConfiguration = larva.require(
		'./lib/utils/getAppConfiguration'
	);
	const getAllPatternsObj = larva.require( './lib/utils/getAllPatternsObj' );
	const getPatternData = larva.require( './lib/utils/getPatternData' );

	const patternConfig = getAppConfiguration( 'patterns' );
	const brandConfig = getAppConfiguration( 'brand' );
	const assetsConfig = getAppConfiguration( 'assets' );
	const themeAssetsConfig = getAppConfiguration( 'themeAssets' );

	const hasProjectPatterns = fs.existsSync(
		patternConfig.projectPatternsDir
	);
	const patternDirs = {
		larva: patternConfig.larvaPatternsDir,
		project: hasProjectPatterns ? patternConfig.projectPatternsDir : null,
	};
	const patterns = {
		larva: getAllPatternsObj( patternConfig.larvaPatternsDir ),
		project: hasProjectPatterns
			? getAllPatternsObj( patternConfig.projectPatternsDir )
			: {},
	};

	const twing = createTwing( larva, patternConfig );
	const themeShellTwing = createTwing( larva, patternConfig, true );
	const app = express();

	const styleIndex = styleIndexLoader( {
		appRoot,
		larva,
		postcss,
		brandId,
	} );

	if ( warmStyleIndex ) {
		styleIndex();
	}

	app.get( '/__larva/health', ( req, res ) => res.json( { ok: true } ) );

	app.get( '/__larva/style-index.json', ( req, res ) => {
		const state = styleIndex();

		if ( 'ready' === state.status ) {
			res.type( 'json' ).sendFile( state.file );
			return;
		}

		res.status( 'pending' === state.status ? 202 : 503 ).json( state );
	} );

	app.get( '/__larva/index.json', ( req, res ) => {
		res.json( {
			appRoot,
			brandId,
			brand: brandConfig,
			larva: { version: larva.version, dir: larva.dir },
			patternDirs,
			patterns,
			tokens: listTokenSets( assetsConfig.path ),
			fixturePatches: describePatches( fixturePatches ),
		} );
	} );

	app.get( '/__larva/render', async ( req, res ) => {
		const { source, type, name } = req.query;
		const variants = patterns[ source ]?.[ type ]?.[ name ];
		const requestedVariant = req.query.variant || 'prototype';

		if ( ! variants || ! variants.includes( requestedVariant ) ) {
			res.status( 404 )
				.type( 'text' )
				.send( 'Unknown pattern or variant.' );
			return;
		}

		const patches =
			'patched' === req.query.fixtures
				? patchesFor( fixturePatches, {
						source,
						type,
						name,
						variant: requestedVariant,
				  } )
				: null;

		if ( patches && ! patches.length ) {
			res.status( 404 )
				.type( 'text' )
				.send( 'No fixture patch for this variant.' );
			return;
		}

		// Clearing, patching and loading the fixture data stay synchronous, so
		// no other request sees patched fixture modules.
		clearFixtureModules( Object.values( patternDirs ) );

		if ( patches ) {
			let applied;

			try {
				applied = applyFixturePatches( patternDirs.project, patches );
			} catch ( e ) {
				res.status( 500 )
					.type( 'text' )
					.send( `Cannot apply fixture patch: ${ e.message }` );
				return;
			}

			res.set(
				'X-Larva-Storybook-Fixture-Patch',
				JSON.stringify( applied )
			);
		}

		// The existing preview links the prototype without a variant segment.
		const variant =
			'prototype' === requestedVariant ? undefined : requestedVariant;
		const ext = [ 'components', 'modules', 'objects' ].includes( type )
			? '.twig'
			: '.html';
		const query = Object.fromEntries(
			Object.entries( req.query ).filter(
				( [ key ] ) => ! ROUTING_KEYS.includes( key )
			)
		);
		const styles = 'base' === req.query.styles ? 'base' : 'theme';
		const shell = 'theme' === req.query.shell ? 'theme' : 'larva';

		const context = {
			source,
			type,
			name,
			variant,
			variants,
			query,
			pattern_nav: {},
			brand: query.tokens ? query.tokens : brandConfig,
			path: `${ type }/${ name }/${ name }${ ext }`,
			data: getPatternData( patternDirs[ source ], {
				type,
				name,
				variant,
			} ),
			storybook: {
				styles,
				shell,
				larva_build: LARVA_BUILD,
				tokens_href: tokensHref( {
					tokens: query.tokens || brandConfig,
					styles,
					brandId,
					larvaDir: larva.dir,
				} ),
			},
		};

		try {
			if ( 'base' === styles ) {
				const themeStylesheets = await twing.render(
					'@storybook/theme-stylesheets.html',
					context
				);
				const fontLayer = toFontLayer( themeStylesheets, postcss );

				context.storybook.base_stylesheets = fontLayer.html;
				res.set(
					'X-Larva-Storybook-Removed',
					JSON.stringify( fontLayer.removed )
				);
			}

			let html = await ( 'theme' === shell
				? themeShellTwing
				: twing
			).render( '@storybook/document.html', context );

			if ( patches?.some( ( patch ) => patch.disableLiveComments ) ) {
				const comments = disableLiveComments( html );

				html = comments.html;
				res.set(
					'X-Larva-Storybook-Live-Comments-Removed',
					String( comments.removed )
				);
			}

			if ( 'theme-build' === req.query.assets ) {
				html = useThemeBuildAssets( html );
			}

			if ( 'local' === req.query.images ) {
				const images = useLocalImages( html );

				html = images.html;
				res.set( 'X-Larva-Storybook-Images', String( images.count ) );
			}

			const prefix = req.get( 'x-larva-storybook-prefix' );

			if ( prefix && PREFIX.test( prefix ) ) {
				html = prefixServedUrls( html, prefix );
			}

			res.type( 'html' ).send( html );
		} catch ( e ) {
			res.status( 500 )
				.type( 'html' )
				.send(
					`<!doctype html><meta charset="utf-8"><pre data-larva-storybook-error>Cannot render template! \n\n${ escapeHtml(
						e
					) }</pre>`
				);
		}
	} );

	app.get(
		new RegExp( `^${ IMAGE_ROUTE }/(\\d+)x(\\d+)\\.svg$` ),
		( req, res ) => {
			const size = parseSize( req.params[ 0 ], req.params[ 1 ] );

			if ( ! size ) {
				res.status( 404 )
					.type( 'text' )
					.send( 'Unsupported image size.' );
				return;
			}

			res.type( 'image/svg+xml' )
				.set( 'Cache-Control', 'public, max-age=86400' )
				.send(
					placeholderSvg( size.width, size.height, req.query.seed )
				);
		}
	);

	app.use(
		[ '/__theme-build/build', `${ THEME_URI }/assets/build` ],
		express.static( path.join( appRoot, 'build' ) )
	);
	app.use( '/__theme-build', express.static( assetsConfig.path ) );
	app.use( LARVA_BUILD, express.static( path.join( larva.dir, 'build' ) ) );

	// Same mapping and precedence as the existing preview server.
	if ( fs.existsSync( assetsConfig.path ) ) {
		app.use( '/assets', express.static( assetsConfig.path ) );
	}

	Object.keys( themeAssetsConfig ).forEach( ( key ) => {
		app.use(
			'/assets/theme/' + key,
			express.static( themeAssetsConfig[ key ] )
		);
	} );

	return app;
}

if ( require.main === module ) {
	const port = Number( process.env.LARVA_STORYBOOK_RENDER_PORT || 6007 );
	const host = process.env.LARVA_STORYBOOK_HOST || '127.0.0.1';

	createRenderServer( { warmStyleIndex: true } ).listen( port, host, () => {
		// eslint-disable-next-line no-console
		console.log(
			`Larva Storybook render server: http://${ host }:${ port } (app root ${ process.cwd() })`
		);
	} );
}

module.exports = { createRenderServer, tokensHref, prefixServedUrls };

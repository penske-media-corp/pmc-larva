'use strict';

/**
 * Theme stylesheet rebuilds and the style index used by the token and
 * theme-style controls.
 *
 * Compiles the theme's `entries/*.scss` as Larva's `build-scss` gulp task
 * does (the theme's installed Sass, glob importer, include paths, compressed
 * output, BOM stripped). Results are only trusted when a rebuild with
 * unchanged tokens equals `build/css` byte for byte. Token values are
 * replaced in copies of the theme's installed `larva-tokens` build files
 * through a Sass importer; no theme or package file is modified.
 */

const crypto = require( 'crypto' );
const fs = require( 'fs' );
const path = require( 'path' );

const TOKEN_IMPORT =
	/(?:^|\/)larva-tokens\/build\/([a-z0-9-]+)\.(map\.scss|map|custom-properties(?:\.css)?)$/;
const BOM = Buffer.from( [ 0xef, 0xbb, 0xbf ] );
const INDEX_VERSION = 7;

function hash( value ) {
	return crypto.createHash( 'sha1' ).update( value ).digest( 'hex' );
}

function escapeRegExp( string ) {
	return string.replace( /[.*+?^${}()|[\]\\]/g, '\\$&' );
}

function listFiles( dir, test ) {
	if ( ! fs.existsSync( dir ) ) {
		return [];
	}

	return fs
		.readdirSync( dir, { withFileTypes: true } )
		.flatMap( ( entry ) => {
			const file = path.join( dir, entry.name );

			if ( entry.isDirectory() ) {
				return listFiles( file, test );
			}

			return test( entry.name ) ? [ file ] : [];
		} )
		.sort();
}

const isScss = ( name ) => name.endsWith( '.scss' );

/**
 * Token sets imported by the theme's Sass; the set imported by
 * `entries/common.inline.scss` comes first.
 *
 * @param {string} appRoot Theme assets directory.
 * @return {string[]} Token set names, for example `sheknows`.
 */
function importedTokenSets( appRoot ) {
	const files = [
		path.join( appRoot, 'entries/common.inline.scss' ),
		...listFiles( path.join( appRoot, 'entries' ), isScss ),
		...listFiles( path.join( appRoot, 'src/scss' ), isScss ),
	];
	const sets = new Set();

	files
		.filter( ( file ) => fs.existsSync( file ) )
		.forEach( ( file ) => {
			for ( const match of fs
				.readFileSync( file, 'utf8' )
				.matchAll(
					/larva-tokens\/build\/([a-z0-9-]+)\.(?:map|custom-properties)/g
				) ) {
				sets.add( match[ 1 ] );
			}
		} );

	return [ ...sets ];
}

function kebab( name ) {
	return name.toLowerCase().replace( /_/g, '-' );
}

function readTokenCatalog( tokensDir, set ) {
	const raw = JSON.parse(
		fs.readFileSync( path.join( tokensDir, `build/${ set }.raw.json` ) )
	);

	return Object.values( raw.props ).map( ( prop ) => ( {
		name: kebab( prop.name ),
		type: prop.type,
		category: prop.category,
		value: String( prop.value ),
	} ) );
}

/**
 * Replace token values in an installed token build file.
 *
 * @param {string} source File contents.
 * @param {string} kind   `map` (Sass map) or `custom-properties` (CSS).
 * @param {Object} tokens Proposed values by token name.
 * @return {{source: string, missing: string[]}} Result and names not found.
 */
function substituteTokens( source, kind, tokens ) {
	const missing = [];
	let result = source;

	Object.entries( tokens ).forEach( ( [ name, value ] ) => {
		const pattern =
			'map' === kind
				? new RegExp(
						`^(\\s*'${ escapeRegExp( name ) }': \\()(.*)(\\),?)$`,
						'm'
				  )
				: new RegExp(
						`([{;]\\s*--${ escapeRegExp( name ) }:\\s*)([^;}]*)`
				  );

		if ( ! pattern.test( result ) ) {
			missing.push( name );
			return;
		}

		result = result.replace(
			pattern,
			( match, before, current, after = '' ) => before + value + after
		);
	} );

	return { source: result, missing };
}

function withoutBom( buffer ) {
	return buffer.subarray( 0, 3 ).equals( BOM )
		? buffer.subarray( 3 )
		: buffer;
}

/**
 * Group label for a compiled rule's source file.
 *
 * @param {?string} source Source path relative to the theme assets directory.
 * @return {string} Group label.
 */
function sourceGroup( source ) {
	if ( ! source ) {
		return 'Unattributed';
	}

	const larva = source.match(
		/@penskemediacorp\/larva-css\/src\/(\d+-[a-z-]+)\//
	);

	if ( larva ) {
		return `Larva CSS ${ larva[ 1 ] }`;
	}

	if ( source.includes( '@penskemediacorp/larva-tokens/' ) ) {
		const set = source.match( /larva-tokens\/build\/([a-z0-9-]+)\./ );

		return set ? `Larva tokens ${ set[ 1 ] }` : 'Larva tokens';
	}

	const generator = source.match(
		/@penskemediacorp\/larva-scss\/.*\/_?([a-z0-9-]+)\.scss$/
	);

	if ( generator ) {
		return `Larva Sass ${ generator[ 1 ] }`;
	}

	const theme = source.match( /^src\/scss\/(?:(\d+-[a-z-]+)\/)?(.*)$/ );

	if ( theme ) {
		const partial = path
			.basename( theme[ 2 ] )
			.replace( /^_/, '' )
			.replace( /\..*$/, '' );

		return `Theme ${ theme[ 1 ] || 'scss' } ${ partial }`;
	}

	return source.startsWith( 'entries/' ) ? 'Theme entries' : 'Unattributed';
}

function atRuleContext( node ) {
	const chain = [];

	for (
		let parent = node.parent;
		parent && 'root' !== parent.type;
		parent = parent.parent
	) {
		if ( 'atrule' === parent.type ) {
			chain.unshift( `@${ parent.name } ${ parent.params }` );
		}
	}

	return chain.join( ' ' );
}

function inKeyframes( node ) {
	for ( let parent = node.parent; parent; parent = parent.parent ) {
		if ( 'atrule' === parent.type && /keyframes$/.test( parent.name ) ) {
			return true;
		}
	}

	return false;
}

function styleRules( root ) {
	const rules = [];

	root.walkRules( ( rule ) => {
		if ( ! inKeyframes( rule ) ) {
			rules.push( rule );
		}
	} );

	return rules;
}

function signature( rule ) {
	return `${ atRuleContext( rule ) }|${ rule.selector }|${ rule.nodes
		.map( String )
		.join( ';' ) }`;
}

/**
 * A value unique to the token's position `k` that stays valid for Sass
 * functions applied to the token (colors stay colors, units keep their
 * unit) and can be recognized in compiled output.
 *
 * @param {Object} token Catalog entry.
 * @param {number} k     Token position.
 * @return {{value: string, find: Function}} Sentinel and output matcher.
 */
function sentinelFor( token, k ) {
	if ( 'color' === token.type ) {
		const rgb = [ 3, Math.floor( k / 250 ) + 1, ( k % 250 ) + 1 ];

		return {
			value: `rgb(${ rgb.join( ', ' ) })`,
			find: ( value ) =>
				colorsIn( value ).some(
					( color ) => color === rgb.join( ',' )
				),
		};
	}

	const number = token.value.match( /^(-?\d*\.?\d+)([a-z%]*)$/i );

	if ( number ) {
		const value = `${ 9001 + k }${ number[ 2 ] }`;

		return {
			value,
			find: ( output ) =>
				new RegExp( `(^|[^\\d.])${ 9001 + k }(?![\\d.])` ).test(
					output
				),
		};
	}

	return {
		value: `LarvaSentinel${ k }, serif`,
		find: ( output ) =>
			new RegExp( `LarvaSentinel${ k }(?!\\d)` ).test( output ),
	};
}

function colorsIn( value ) {
	const colors = [];

	for ( const match of value.matchAll(
		/#([0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})\b|rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/gi
	) ) {
		if ( match[ 1 ] ) {
			let hex = match[ 1 ];

			if ( hex.length <= 4 ) {
				hex = [ ...hex ].map( ( digit ) => digit + digit ).join( '' );
			}

			colors.push(
				[ 0, 2, 4 ]
					.map( ( i ) => parseInt( hex.slice( i, i + 2 ), 16 ) )
					.join( ',' )
			);
		} else {
			colors.push(
				[ match[ 2 ], match[ 3 ], match[ 4 ] ].map( Number ).join( ',' )
			);
		}
	}

	return colors;
}

/**
 * @param {Object} options
 * @param {string} options.appRoot Theme assets directory.
 * @param {Object} options.larva   Resolved Larva package (`require`).
 * @param {Object} options.postcss PostCSS.
 * @param {string} options.workDir Directory for generated token files.
 */
function createThemeCss( { appRoot, larva, postcss, workDir } ) {
	const sass = larva.require( 'sass' );
	const globImporter = larva.require( 'node-sass-glob-importer' );
	const tokensDir = path.dirname(
		require.resolve( '@penskemediacorp/larva-tokens/package.json', {
			paths: [ appRoot ],
		} )
	);
	const buildDir = path.join( appRoot, 'build/css' );
	const entries = listFiles( path.join( appRoot, 'entries' ), isScss );
	const tokenSets = importedTokenSets( appRoot );
	const builds = new Map();

	function tokenImporter( set, tokens, dir ) {
		return ( url ) => {
			const match = url.match( TOKEN_IMPORT );

			if ( ! match || match[ 1 ] !== set ) {
				return null;
			}

			const kind = match[ 2 ].startsWith( 'map' )
				? 'map'
				: 'custom-properties';
			const name = `${ set }.${
				'map' === kind ? 'map.scss' : 'custom-properties.css'
			}`;
			const file = path.join( dir, name );

			if ( ! fs.existsSync( file ) ) {
				fs.mkdirSync( dir, { recursive: true } );
				fs.writeFileSync(
					file,
					substituteTokens(
						fs.readFileSync(
							path.join( tokensDir, 'build', name ),
							'utf8'
						),
						kind,
						tokens
					).source
				);
			}

			return { file };
		};
	}

	// Drops the theme's own partials; Larva CSS and token imports remain.
	function larvaOnlyImporter( url, prev ) {
		if (
			url.startsWith( '@penskemediacorp/' ) ||
			! (
				'stdin' === prev ||
				prev.includes( `${ path.sep }entries${ path.sep }` )
			)
		) {
			return null;
		}

		return { contents: '' };
	}

	function compile( entry, importers, sourceMap ) {
		const result = sass.renderSync( {
			file: entry,
			includePaths: [
				path.join( appRoot, 'node_modules' ),
				path.join( appRoot, 'src/scss' ),
			],
			importer: [ ...importers, globImporter() ],
			outputStyle: 'compressed',
			logger: { warn() {}, debug() {} },
			...( sourceMap
				? {
						sourceMap: true,
						outFile: path.join( buildDir, 'index.css' ),
						omitSourceMapUrl: true,
				  }
				: {} ),
		} );

		return {
			css: withoutBom( result.css ).toString(),
			map: sourceMap ? JSON.parse( result.map.toString() ) : null,
		};
	}

	/**
	 * Compile every entry.
	 *
	 * @param {Object}  [variant]         Build variant.
	 * @param {string}  variant.set       Token set for proposed values.
	 * @param {Object}  variant.tokens    Proposed values by token name.
	 * @param {boolean} variant.larvaOnly Omit the theme's own partials.
	 * @return {Object} `{ ok, files: Map(name => css), error }`.
	 */
	function build( variant = {} ) {
		const key = hash( JSON.stringify( variant ) );

		if ( builds.has( key ) ) {
			return builds.get( key );
		}

		const importers = [];

		if ( variant.tokens ) {
			importers.push(
				tokenImporter(
					variant.set,
					variant.tokens,
					path.join( workDir, key.slice( 0, 12 ) )
				)
			);
		}

		if ( variant.larvaOnly ) {
			importers.push( larvaOnlyImporter );
		}

		const files = new Map();
		let result;

		try {
			entries.forEach( ( entry ) => {
				files.set(
					path.basename( entry ).replace( /\.scss$/, '.css' ),
					compile( entry, importers, false ).css
				);
			} );
			result = { ok: true, files };
		} catch ( e ) {
			result = { ok: false, files, error: e.message.split( '\n' )[ 0 ] };
		}

		builds.set( key, result );
		return result;
	}

	/**
	 * Rebuild with unchanged tokens and compare with `build/css`.
	 *
	 * @return {Object} `{ reproducible, sass, files: [{ file, identical }] }`.
	 */
	function verify() {
		const current = build();
		const files = [ ...current.files ].map( ( [ file, css ] ) => {
			const built = path.join( buildDir, file );

			return {
				file,
				identical:
					fs.existsSync( built ) &&
					withoutBom( fs.readFileSync( built ) ).toString() === css,
			};
		} );

		return {
			reproducible:
				current.ok && files.every( ( file ) => file.identical ),
			sass: sass.info.split( /\s+/ ).slice( 0, 2 ).join( ' ' ),
			error: current.error,
			files,
		};
	}

	function sources( entry ) {
		const sheet = path.basename( entry ).replace( /\.scss$/, '.css' );
		const { css, map } = compile( entry, [], true );
		const root = postcss.parse( css, {
			from: path.join( buildDir, sheet ),
			map: { prev: map, inline: false, annotation: false },
		} );

		return styleRules( root ).map( ( rule ) => {
			const origin = rule.source?.input.origin(
				rule.source.start.line,
				rule.source.start.column
			);

			return origin?.file ? path.relative( appRoot, origin.file ) : null;
		} );
	}

	/**
	 * Whether a compiled value is inert while custom properties apply: a
	 * `var()` fallback, or a value followed in the same rule by a `var()`
	 * declaration of the same property (Larva's `prop: value; prop:
	 * var(--token, value)` pattern).
	 *
	 * @param {Object} decl PostCSS declaration.
	 * @return {boolean} Inert.
	 */
	function isFallback( decl ) {
		if ( decl.value.includes( 'var(' ) ) {
			return true;
		}

		for ( let next = decl.next(); next; next = next.next() ) {
			if (
				'decl' === next.type &&
				next.prop === decl.prop &&
				next.value.includes( 'var(' ) &&
				( next.important || ! decl.important )
			) {
				return true;
			}
		}

		return false;
	}

	function declarations( css ) {
		const decls = [];

		postcss.parse( css ).walkDecls( ( decl ) => {
			if ( ! decl.prop.startsWith( '--' ) && ! inKeyframes( decl ) ) {
				decls.push( decl );
			}
		} );

		return decls;
	}

	/**
	 * Declarations whose compiled value follows each token. One rebuild
	 * gives every token a recognizable sentinel; each changed declaration
	 * (other than custom properties and inert fallbacks) is attributed to
	 * the tokens whose sentinel it contains. Values derived by Sass
	 * functions (for example `darken()`) contain no sentinel and are
	 * reported separately.
	 *
	 * @param {Object[]} catalog Token set catalog.
	 * @param {string}   set     Token set.
	 * @param {Map}      current Current build files.
	 * @return {Object} `{ byToken: Map(name => use), derived, error }`.
	 */
	function compiledUses( catalog, set, current ) {
		const sentinels = catalog.map( ( token, k ) => ( {
			token,
			...sentinelFor( token, k ),
		} ) );
		const changed = build( {
			set,
			tokens: Object.fromEntries(
				sentinels.map( ( item ) => [ item.token.name, item.value ] )
			),
		} );

		if ( ! changed.ok ) {
			return { error: changed.error, byToken: new Map(), derived: null };
		}

		const byToken = new Map(
			catalog.map( ( token ) => [
				token.name,
				{ count: 0, fallbacks: 0, files: {}, samples: [] },
			] )
		);
		const derived = { count: 0, samples: [] };
		const sample = ( decl, file ) => ( {
			file,
			context: atRuleContext( decl.parent ),
			selector: decl.parent.selector,
			prop: decl.prop,
			value: decl.value,
		} );

		current.forEach( ( css, file ) => {
			const before = declarations( css );
			const after = declarations( changed.files.get( file ) || '' );

			if ( before.length !== after.length ) {
				derived.count += Math.abs( before.length - after.length );
				derived.samples.push( { file, structureChanged: true } );
				return;
			}

			before.forEach( ( decl, i ) => {
				if ( decl.value === after[ i ].value ) {
					return;
				}

				const matched = sentinels.filter( ( item ) =>
					item.find( after[ i ].value )
				);

				if ( ! matched.length ) {
					if ( ! isFallback( decl ) ) {
						derived.count++;

						if ( derived.samples.length < 20 ) {
							derived.samples.push( sample( decl, file ) );
						}
					}

					return;
				}

				matched.forEach( ( { token } ) => {
					const use = byToken.get( token.name );

					if ( isFallback( decl ) ) {
						use.fallbacks++;
						return;
					}

					use.count++;
					use.files[ file ] = ( use.files[ file ] || 0 ) + 1;

					if ( use.samples.length < 5 ) {
						use.samples.push( sample( decl, file ) );
					}
				} );
			} );
		} );

		builds.clear();
		return { byToken, derived };
	}

	function cacheKey() {
		const files = [
			...listFiles( buildDir, ( name ) => name.endsWith( '.css' ) ),
			...entries,
			...listFiles( path.join( appRoot, 'src/scss' ), isScss ),
			...tokenSets.map( ( set ) =>
				path.join( tokensDir, `build/${ set }.raw.json` )
			),
		];

		return hash(
			JSON.stringify( [
				INDEX_VERSION,
				files.map( ( file ) => [
					path.relative( appRoot, file ),
					hash( fs.readFileSync( file ) ),
				] ),
			] )
		).slice( 0, 16 );
	}

	/**
	 * Style index for the browser controls: per stylesheet, the Larva or
	 * theme origin and source group of every rule, keyed as `css-keys.mjs`
	 * keys CSSOM rules; per token, runtime `var()` uses and compiled uses.
	 *
	 * @param {Object} keys `css-keys.mjs` module.
	 * @return {Object} Index.
	 */
	function styleIndex( keys ) {
		const verification = verify();
		const current = build();
		const larvaOnly = build( { larvaOnly: true } );
		const groups = [];
		const groupIds = new Map();
		const sheets = {};
		const larvaSelectors = new Set();

		const groupId = ( layer, source ) => {
			const generator = source.match( /^Larva Sass (.*)$/ );
			let label = source;

			if ( generator ) {
				label = `${
					'theme' === layer ? 'Theme' : 'Larva CSS'
				} via Larva Sass ${ generator[ 1 ] }`;
			}

			const key = `${ layer }|${ label }`;

			if ( ! groupIds.has( key ) ) {
				groupIds.set( key, groups.length );
				groups.push( { layer, label } );
			}

			return groupIds.get( key );
		};

		entries.forEach( ( entry ) => {
			const sheet = path.basename( entry ).replace( /\.scss$/, '.css' );
			const css = current.files.get( sheet );

			if ( ! css ) {
				return;
			}

			const shared = new Map();

			styleRules(
				postcss.parse( larvaOnly.files.get( sheet ) || '' )
			).forEach( ( rule ) => {
				const sig = signature( rule );

				shared.set( sig, ( shared.get( sig ) || 0 ) + 1 );
				larvaSelectors.add(
					`${ keys.normalizeContext(
						atRuleContext( rule )
					) }|${ keys.normalizeSelector( rule.selector ) }`
				);
			} );

			const ruleSources = sources( entry );
			const keyer = keys.createKeyer();
			const rules = {};

			styleRules( postcss.parse( css ) ).forEach( ( rule, i ) => {
				const sig = signature( rule );
				const isShared = shared.get( sig ) > 0;
				const group = sourceGroup( ruleSources[ i ] );
				let layer = 'theme';

				if ( isShared ) {
					shared.set( sig, shared.get( sig ) - 1 );
					layer = 'larva';
				}

				// The brand's token file defines tokens wherever it is
				// imported, including second copies imported by theme Sass.
				if ( `Larva tokens ${ tokenSets[ 0 ] }` === group ) {
					layer = 'tokens';
				}

				rules[ keyer( atRuleContext( rule ), rule.selector ) ] = [
					groupId( layer, group ),
					`${ keys.normalizeContext(
						atRuleContext( rule )
					) }|${ keys.normalizeSelector( rule.selector ) }`,
				];
			} );

			// `head` and `length` let the browser find this file inside a
			// <style> that concatenates several files.
			sheets[ sheet ] = {
				hash: keys.sheetHash( css ),
				head: css.trim().slice( 0, 64 ),
				length: css.trim().length,
				rules,
			};
		} );

		// Theme rules for a selector Larva also styles in the same context
		// replace or extend Larva declarations; other theme rules add
		// selectors (which can still win over Larva by specificity).
		Object.values( sheets ).forEach( ( sheet ) => {
			Object.keys( sheet.rules ).forEach( ( key ) => {
				const [ group, selectorKey ] = sheet.rules[ key ];

				sheet.rules[ key ] =
					'theme' === groups[ group ].layer
						? [ group, larvaSelectors.has( selectorKey ) ? 1 : 0 ]
						: [ group ];
			} );
		} );

		const set = tokenSets[ 0 ];
		const catalog = set ? readTokenCatalog( tokensDir, set ) : [];
		const compiled = verification.reproducible
			? compiledUses( catalog, set, current.files )
			: {
					error: 'Theme CSS does not reproduce from Sass.',
					byToken: new Map(),
					derived: null,
			  };
		const tokens = catalog.map( ( token ) => {
			const pattern = new RegExp(
				`var\\(\\s*--${ escapeRegExp( token.name ) }\\s*[,)]`,
				'g'
			);
			let runtimeUses = 0;

			current.files.forEach( ( css ) => {
				runtimeUses += ( css.match( pattern ) || [] ).length;
			} );

			return {
				...token,
				runtimeUses,
				compiled: compiled.byToken.get( token.name ) ?? {
					error: compiled.error,
				},
			};
		} );

		return {
			version: INDEX_VERSION,
			cacheKey: cacheKey(),
			tokenSet: set || null,
			otherTokenSets: tokenSets.slice( 1 ),
			verification,
			larvaOnly: larvaOnly.ok
				? { ok: true }
				: { ok: false, error: larvaOnly.error },
			groups,
			sheets,
			tokens,
			derivedCompiledUses: compiled.derived,
		};
	}

	return {
		entries,
		tokenSets,
		tokensDir,
		catalog: ( set ) => readTokenCatalog( tokensDir, set ),
		build,
		verify,
		cacheKey,
		styleIndex,
	};
}

module.exports = {
	createThemeCss,
	substituteTokens,
	sourceGroup,
	sentinelFor,
	colorsIn,
	importedTokenSets,
};

import {
	existsSync,
	mkdirSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from 'node:fs';
import path from 'node:path';

import { placePattern, variantLabel } from './navigation.mjs';

const TWIG_TYPES = [ 'components', 'modules', 'objects' ];
const TYPE_NOUNS = {
	__tests__: 'page',
	algorithms: 'algorithm',
	components: 'component',
	modules: 'module',
	objects: 'object',
	'one-offs': 'one-off',
};

function exportName( variant, used ) {
	const pascal = variant
		.split( /[^a-zA-Z0-9]+/ )
		.filter( Boolean )
		.map( ( part ) => part[ 0 ].toUpperCase() + part.slice( 1 ) )
		.join( '' );
	let name = /^[A-Za-z]/.test( pascal ) ? pascal : `Variant${ pascal }`;

	while ( used.has( name ) ) {
		name += '_';
	}

	used.add( name );

	return name;
}

function readIfExists( file ) {
	return existsSync( file ) ? readFileSync( file, 'utf8' ) : null;
}

function templateFile( type, name ) {
	return `${ name }${ TWIG_TYPES.includes( type ) ? '.twig' : '.html' }`;
}

function slug( title ) {
	return title
		.toLowerCase()
		.replace( /[^a-z0-9]+/g, '-' )
		.replace( /^-|-$/g, '' );
}

/**
 * Merge brand inventories into sidebar entries. Pages merge by their
 * semantic label; every other pattern merges by `source/type/name`.
 *
 * @param {Array} brands Brands with their render server index.
 * @return {Map} Entries keyed by merge key.
 */
function collectEntries( brands ) {
	const entries = new Map();

	for ( const brand of brands ) {
		for ( const [ source, types ] of Object.entries(
			brand.index.patterns
		) ) {
			for ( const [ type, names ] of Object.entries( types ) ) {
				for ( const [ name, variants ] of Object.entries( names ) ) {
					if ( ! variants.length ) {
						continue;
					}

					const place = placePattern( brand.id, source, type, name );
					const key =
						'Pages' === place.group
							? `Pages/${ place.label }`
							: `${ source }/${ type }/${ name }`;

					if ( ! entries.has( key ) ) {
						entries.set( key, { ...place, type, refs: {} } );
					}

					entries.get( key ).refs[ brand.id ] = {
						source,
						type,
						name,
						variants,
						dir: path.join(
							brand.index.patternDirs[ source ],
							type,
							name
						),
					};
				}
			}
		}
	}

	return entries;
}

/**
 * Give every entry a unique title, adding the pattern type on collisions.
 *
 * @param {Map} entries Entries from `collectEntries`.
 */
function assignTitles( entries ) {
	const byTitle = new Map();

	for ( const entry of entries.values() ) {
		const title = `${ entry.group }/${ entry.label }`;

		byTitle.set( title, [ ...( byTitle.get( title ) ?? [] ), entry ] );
	}

	for ( const [ title, group ] of byTitle ) {
		group.forEach( ( entry ) => {
			entry.title =
				group.length > 1
					? `${ title } (${ TYPE_NOUNS[ entry.type ] ?? entry.type })`
					: title;
		} );
	}
}

export const PATCHED_SUFFIX = ' (preview fixture patch)';

/**
 * Preview fixture patches from a brand's render server index that repair
 * variants of `ref`, by variant.
 *
 * @param {Object} brand Brand with `index`.
 * @param {Object} ref   `{ source, type, name, variants }`.
 * @return {Object} Patch metadata lists keyed by variant; only patched ones.
 */
function fixturePatchesFor( brand, ref ) {
	const byVariant = {};

	for ( const patch of brand.index.fixturePatches ?? [] ) {
		for ( const route of patch.variants ) {
			if (
				route.source === ref.source &&
				route.type === ref.type &&
				route.name === ref.name &&
				ref.variants.includes( route.variant )
			) {
				( byVariant[ route.variant ] ??= [] ).push( {
					id: patch.id,
					fixture: patch.fixture,
					reason: patch.reason,
					introducedIn: patch.introducedIn,
					disableLiveComments: Boolean( patch.disableLiveComments ),
				} );
			}
		}
	}

	return byVariant;
}

function storiesModule( entry, brands ) {
	const available = brands.filter( ( brand ) => entry.refs[ brand.id ] );
	const patched = Object.fromEntries(
		available.map( ( brand ) => [
			brand.id,
			fixturePatchesFor( brand, entry.refs[ brand.id ] ),
		] )
	);
	const variants = [
		...new Set(
			available.flatMap( ( brand ) => entry.refs[ brand.id ].variants )
		),
	].sort( ( a, b ) => ( 'prototype' === b ) - ( 'prototype' === a ) );
	const componentLabel = entry.title.split( '/' ).pop();

	const sources = available.map( ( brand ) => {
		const ref = entry.refs[ brand.id ];
		const template = templateFile( ref.type, ref.name );
		const fixtures = ref.variants
			.map( ( variant ) => `\`${ ref.name }.${ variant }.js\`` )
			.join( ', ' );
		const readme = readIfExists( path.join( ref.dir, 'README.md' ) );
		const patches = Object.entries( patched[ brand.id ] ).flatMap(
			( [ variant, list ] ) =>
				list.map(
					( patch ) =>
						`**${ brand.label } preview fixture patch** \`${
							patch.id
						}\` for ${ variant }, not in theme source: ${
							patch.reason
						} Patches \`${ patch.fixture }\` in the preview only; ${
							patch.introducedIn
						}${
							patch.disableLiveComments
								? ' Live comments are disabled: the Spot.IM comments launcher is replaced by a notice.'
								: ''
						} The unpatched story keeps the theme fixture's own result.`
				)
		);

		return {
			brand,
			ref,
			template,
			description: [
				`**${ brand.label }**: \`${ ref.source }/${ ref.type }/${ ref.name }/${ template }\` with ${ fixtures }.`,
				...patches,
				readme,
			]
				.filter( Boolean )
				.join( '\n\n' ),
			twig: readIfExists( path.join( ref.dir, template ) ),
		};
	} );

	const parameters = {
		larva: {
			frame: '__tests__' === entry.type ? 'page' : 'inspect',
			brands: Object.fromEntries(
				sources.map( ( { brand, ref } ) => [
					brand.id,
					{
						source: ref.source,
						type: ref.type,
						name: ref.name,
						variants: ref.variants,
						...( Object.keys( patched[ brand.id ] ).length
							? { fixturePatches: patched[ brand.id ] }
							: {} ),
					},
				] )
			),
		},
		docs: {
			description: {
				component: [
					'Rendered by Twig from existing fixture data, separately for each brand that has this pattern:',
					...sources.map( ( { description } ) => description ),
				].join( '\n\n' ),
			},
			source: {
				code: sources
					.map(
						( { brand, ref, template, twig } ) =>
							`{# ${ brand.label }: ${ ref.source }/${
								ref.type
							}/${ ref.name }/${ template } #}\n${
								twig ?? `Template not found: ${ template }`
							}`
					)
					.join( '\n\n' ),
				language: 'html',
			},
		},
	};

	const used = new Set();
	const story = ( exported, name, tags, variant, isPatched = false ) =>
		`export const ${ exported } = { name: ${ JSON.stringify(
			name
		) }, tags: ${ JSON.stringify(
			tags
		) }, parameters: { larva: { variant: ${ JSON.stringify( variant ) }${
			isPatched ? ', fixtures: "patched"' : ''
		} } } };`;
	const stories = variants.flatMap( ( variant ) => {
		const tags = available
			.filter( ( brand ) =>
				entry.refs[ brand.id ].variants.includes( variant )
			)
			.map( ( brand ) => brand.id );
		const patchedTags = tags.filter( ( id ) => patched[ id ][ variant ] );
		const name =
			1 === variants.length ? componentLabel : variantLabel( variant );

		return [
			story( exportName( variant, used ), name, tags, variant ),
			...( patchedTags.length
				? [
						story(
							exportName(
								`${ variant }-preview-fixture-patch`,
								used
							),
							name + PATCHED_SUFFIX,
							patchedTags,
							variant,
							true
						),
				  ]
				: [] ),
		];
	} );

	return {
		count: stories.length,
		code: [
			'// Generated by larva-storybook from theme pattern inventories. Do not edit.',
			`export default { title: ${ JSON.stringify(
				entry.title
			) }, tags: [ 'autodocs' ], parameters: ${ JSON.stringify(
				parameters
			) } };`,
			...stories,
			'',
		].join( '\n' ),
	};
}

/**
 * Write one CSF file per sidebar entry, a navigation receipt and a config
 * module for the preview.
 *
 * @param {Array}  brands         Brands: `{ id, label, renderServerUrl, index }`,
 *                                where `index` is the brand render server's
 *                                `/__larva/index.json` response.
 * @param {string} outDir         Directory to replace with generated files.
 * @param {Object} [options]
 * @param {string} [options.mode] `dev` (render servers) or `static`.
 * @return {{stories: number, entries: number}} Counts written.
 */
export function generateStories( brands, outDir, { mode = 'dev' } = {} ) {
	rmSync( outDir, { recursive: true, force: true } );
	mkdirSync( path.join( outDir, 'stories' ), { recursive: true } );

	const entries = collectEntries( brands );

	assignTitles( entries );

	let stories = 0;
	const navigation = [];

	for ( const entry of entries.values() ) {
		const module = storiesModule( entry, brands );

		// Flat names: pattern types such as `__tests__` must not become
		// directories that Jest treats as test suites.
		writeFileSync(
			path.join(
				outDir,
				'stories',
				`${ slug( entry.title ) }.stories.js`
			),
			module.code
		);
		stories += module.count;
		navigation.push( {
			title: entry.title,
			id: slug( entry.title ),
			mapping: entry.mapping,
			brands: Object.fromEntries(
				Object.entries( entry.refs ).map(
					( [ id, { source, type, name, variants } ] ) => {
						const patchedVariants = Object.keys(
							fixturePatchesFor(
								brands.find( ( brand ) => brand.id === id ),
								{ source, type, name, variants }
							)
						);

						return [
							id,
							{
								source,
								type,
								name,
								variants,
								...( patchedVariants.length
									? { patchedVariants }
									: {} ),
							},
						];
					}
				)
			),
		} );
	}

	navigation.sort( ( a, b ) => a.title.localeCompare( b.title ) );
	writeFileSync(
		path.join( outDir, 'navigation.json' ),
		JSON.stringify( navigation, null, '\t' ) + '\n'
	);

	writeFileSync(
		path.join( outDir, 'config.js' ),
		`// Generated by larva-storybook. Do not edit.\nexport default ${ JSON.stringify(
			{
				mode,
				defaultBrand: brands[ 0 ].id,
				brands: brands.map( ( brand ) => ( {
					id: brand.id,
					label: brand.label,
					// Same-origin brand proxy (dev) or exported directory.
					base:
						'static' === mode
							? `./brands/${ brand.id }`
							: `/__brands/${ brand.id }`,
					configBrand: brand.index.brand ?? null,
					tokens: 'static' === mode ? [] : brand.index.tokens,
					larvaVersion: brand.index.larva.version,
					fixturePatches: ( brand.index.fixturePatches ?? [] ).map(
						( {
							id,
							fixture,
							reason,
							variants,
							disableLiveComments,
						} ) => ( {
							id,
							fixture,
							reason,
							disableLiveComments: Boolean( disableLiveComments ),
							variants: variants.map(
								( route ) =>
									`${ route.type }/${ route.name }/${ route.variant }`
							),
						} )
					),
					...( 'static' === mode
						? {}
						: {
								renderServerUrl: brand.renderServerUrl,
								appRoot: brand.index.appRoot,
						  } ),
				} ) ),
			},
			null,
			'\t'
		) };\n`
	);

	return { stories, entries: entries.size };
}

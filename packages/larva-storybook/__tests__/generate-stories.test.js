const { execFileSync } = require( 'child_process' );
const fs = require( 'fs' );
const os = require( 'os' );
const path = require( 'path' );

const GENERATOR = path.join( __dirname, '../lib/generate-stories.mjs' );

function brand( id, label, project, larva = {} ) {
	return {
		id,
		label,
		renderServerUrl: `http://127.0.0.1/${ id }`,
		index: {
			appRoot: `/themes/${ id }`,
			brand: 'variety' === id ? 'variety' : undefined,
			larva: { version: '1.80.1' },
			patternDirs: {
				larva: `/themes/${ id }/larva`,
				project: `/themes/${ id }/src/patterns`,
			},
			patterns: { larva, project },
			tokens: 'variety' === id ? [ 'variety', 'deadline' ] : [],
		},
	};
}

// The generator is an ES module; Jest here runs CommonJS.
function generate( brands, mode = 'dev' ) {
	const outDir = fs.mkdtempSync( path.join( os.tmpdir(), 'larva-sb-' ) );
	const script = `
		import { generateStories } from ${ JSON.stringify( GENERATOR ) };
		const counts = generateStories( ${ JSON.stringify(
			brands
		) }, ${ JSON.stringify( outDir ) }, { mode: ${ JSON.stringify(
			mode
		) } } );
		process.stdout.write( JSON.stringify( counts ) );
	`;
	const counts = JSON.parse(
		execFileSync( process.execPath, [
			'--input-type=module',
			'-e',
			script,
		] )
	);
	const stories = Object.fromEntries(
		fs
			.readdirSync( path.join( outDir, 'stories' ) )
			.map( ( file ) => [
				file,
				fs.readFileSync( path.join( outDir, 'stories', file ), 'utf8' ),
			] )
	);
	const navigation = JSON.parse(
		fs.readFileSync( path.join( outDir, 'navigation.json' ), 'utf8' )
	);

	const config = fs.readFileSync( path.join( outDir, 'config.js' ), 'utf8' );

	fs.rmSync( outDir, { recursive: true, force: true } );

	return { counts, stories, navigation, config };
}

describe( 'story generation', () => {
	const { counts, stories, navigation } = generate( [
		brand(
			'variety',
			'Variety',
			{
				__tests__: { homepage: [ 'prototype' ] },
				modules: {
					header: [ 'prototype', 'vip' ],
					story: [ 'prototype' ],
					'homepage-awards': [ 'prototype' ],
				},
				objects: { 'o-story': [ 'prototype' ] },
			},
			{ modules: { header: [ 'prototype' ] } }
		),
		brand( 'sheknows', 'SheKnows', {
			__tests__: { 'front-page': [ 'prototype' ] },
			modules: { header: [ 'prototype' ] },
		} ),
	] );
	const byTitle = Object.fromEntries(
		navigation.map( ( entry ) => [ entry.title, entry.brands ] )
	);

	it( 'merges each brand homepage into one page story', () => {
		expect( byTitle[ 'Pages/Homepage' ] ).toEqual( {
			variety: {
				source: 'project',
				type: '__tests__',
				name: 'homepage',
				variants: [ 'prototype' ],
			},
			sheknows: {
				source: 'project',
				type: '__tests__',
				name: 'front-page',
				variants: [ 'prototype' ],
			},
		} );
		expect( stories[ 'pages-homepage.stories.js' ] ).toContain(
			'"frame":"page"'
		);
	} );

	it( 'tags each variant with only the brands that have its fixture', () => {
		const header = stories[ 'site-chrome-headers-header.stories.js' ];

		expect( header ).toContain(
			'export const Prototype = { name: "Default", tags: ["variety","sheknows"]'
		);
		expect( header ).toContain(
			'export const Vip = { name: "VIP", tags: ["variety"]'
		);
		expect( header ).toContain( '"frame":"inspect"' );
	} );

	it( 'keeps unmapped, shared Larva and colliding patterns distinct', () => {
		expect( Object.keys( byTitle ) ).toEqual(
			expect.arrayContaining( [
				'Catalog/Modules/Homepage awards',
				'Diagnostics/Larva patterns/Modules/header',
				'Editorial/Story cards/Story (module)',
				'Editorial/Story cards/Story (object)',
			] )
		);
		expect( counts ).toEqual( { stories: 7, entries: 6 } );
	} );
} );

describe( 'preview fixture patch stories', () => {
	const sheknows = brand( 'sheknows', 'SheKnows', {
		modules: { header: [ 'prototype' ] },
	} );

	sheknows.index.fixturePatches = [
		{
			id: 'header-data',
			fixture: 'modules/header/header.prototype.js',
			reason: 'Adds missing header data.',
			introducedIn: 'abc123 changed the fixture.',
			variants: [
				{
					source: 'project',
					type: 'modules',
					name: 'header',
					variant: 'prototype',
				},
			],
		},
	];

	const { stories, navigation } = generate( [
		brand( 'variety', 'Variety', {
			modules: { header: [ 'prototype', 'vip' ] },
		} ),
		sheknows,
	] );
	const header = stories[ 'site-chrome-headers-header.stories.js' ];
	const parameters = JSON.parse(
		header.match( /^export default .* parameters: (.*) };$/m )[ 1 ]
	);

	it( 'adds a labeled sibling for the patched brand, keeping the original story', () => {
		expect( header ).toContain(
			'export const Prototype = { name: "Default", tags: ["variety","sheknows"], parameters: { larva: { variant: "prototype" } } };'
		);
		expect( header ).toContain(
			'export const PrototypePreviewFixturePatch = { name: "Default (preview fixture patch)", tags: ["sheknows"], parameters: { larva: { variant: "prototype", fixtures: "patched" } } };'
		);
		expect( header.match( /fixtures: "patched"/g ) ).toHaveLength( 1 );
	} );

	it( 'carries patch provenance for the patched brand only', () => {
		expect( parameters.larva.brands.sheknows.fixturePatches ).toEqual( {
			prototype: [
				{
					id: 'header-data',
					fixture: 'modules/header/header.prototype.js',
					reason: 'Adds missing header data.',
					introducedIn: 'abc123 changed the fixture.',
					disableLiveComments: false,
				},
			],
		} );
		expect( parameters.larva.brands.variety ).not.toHaveProperty(
			'fixturePatches'
		);
		expect( parameters.docs.description.component ).toContain(
			'**SheKnows preview fixture patch** `header-data` for prototype, not in theme source'
		);
		expect( navigation[ 0 ].brands.sheknows.patchedVariants ).toEqual( [
			'prototype',
		] );
		expect( navigation[ 0 ].brands.variety ).not.toHaveProperty(
			'patchedVariants'
		);
	} );
} );

describe( 'static story generation', () => {
	const brands = [
		brand( 'variety', 'Variety', { modules: { header: [ 'prototype' ] } } ),
		brand( 'sheknows', 'SheKnows', {
			modules: { header: [ 'prototype' ] },
		} ),
	];

	it( 'points brands at exported directories, without render servers or local paths', () => {
		const { config, stories } = generate( brands, 'static' );
		const dev = generate( brands ).config;

		expect( config ).toContain( '"mode": "static"' );
		expect( config ).toContain( '"base": "./brands/variety"' );
		expect( config ).toContain( '"base": "./brands/sheknows"' );
		expect( config ).not.toMatch(
			/127\.0\.0\.1|renderServerUrl|appRoot|\/themes\//
		);
		expect( dev ).toContain(
			'"renderServerUrl": "http://127.0.0.1/variety"'
		);
		expect( Object.values( stories ).join( '\n' ) ).not.toContain(
			'/themes/'
		);
	} );
} );

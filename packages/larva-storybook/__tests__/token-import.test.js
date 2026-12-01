const { execFileSync } = require( 'child_process' );
const path = require( 'path' );

const MODULE = path.join( __dirname, '../lib/token-import.mjs' );

const CATALOG = [
	{
		name: 'color-brand-primary',
		type: 'color',
		category: 'text-color',
		value: 'rgb(169, 19, 30)',
	},
	{
		name: 'background-color-body',
		type: 'color',
		category: 'background-color',
		value: 'rgb(255, 248, 241)',
	},
	{ name: 'spacing-2', type: 'unit', category: 'spacing', value: '2rem' },
	{
		name: 'font-weight-bold',
		type: 'number',
		category: 'font-weight',
		value: '700',
	},
	{
		name: 'font-family-primary',
		type: 'font-family',
		category: 'font-family',
		value: 'Georgia, serif',
	},
];

// The module is an ES module; Jest here runs CommonJS.
function call( name, ...args ) {
	const script = `
		import * as tokens from ${ JSON.stringify( MODULE ) };
		process.stdout.write( JSON.stringify( tokens[ ${ JSON.stringify(
			name
		) } ]( ...${ JSON.stringify( args ) } ) ) );
	`;

	return JSON.parse(
		execFileSync( process.execPath, [
			'--input-type=module',
			'-e',
			script,
		] )
	);
}

const statuses = ( result ) =>
	Object.fromEntries(
		result.entries.map( ( entry ) => [ entry.path, entry.status ] )
	);

describe( 'token import', () => {
	it( 'maps Larva token names in any of their spellings to the brand set', () => {
		const result = call(
			'importTokens',
			JSON.stringify( {
				COLOR_BRAND_PRIMARY: '#0b6e4f',
				'--background-color-body': '#f4f7f5',
				'font-weight-bold': 700,
			} ),
			CATALOG
		);

		expect( result.format ).toBe( 'larva' );
		expect( result.tokens ).toEqual( {
			'color-brand-primary': '#0b6e4f',
			'background-color-body': '#f4f7f5',
		} );
		expect( statuses( result )[ 'font-weight-bold' ] ).toBe( 'unchanged' );
		expect( result.canApply ).toBe( true );
	} );

	it( 'blocks applying when any value is invalid or unsafe', () => {
		const result = call(
			'importTokens',
			JSON.stringify( {
				'color-brand-primary': 'teal-ish',
				'spacing-2': '2 rem',
				'font-weight-bold': 'heavy',
				'background-color-body': 'var(--color-white)',
				'font-family-primary': 'Georgia; color: red',
			} ),
			CATALOG
		);

		expect( Object.values( statuses( result ) ) ).toEqual(
			Array( 5 ).fill( 'error' )
		);
		expect( result.tokens ).toEqual( {} );
		expect( result.canApply ).toBe( false );
	} );

	it( 'skips names outside the brand set with a suggestion', () => {
		const result = call(
			'importTokens',
			JSON.stringify( { 'color-brand-primery': '#0b6e4f' } ),
			CATALOG
		);

		expect( result.entries[ 0 ] ).toMatchObject( {
			status: 'unknown',
			message: expect.stringContaining(
				'Did you mean color-brand-primary?'
			),
		} );
		expect( result.canApply ).toBe( false );
	} );

	it( 'reads Design Tokens files and resolves references within them', () => {
		const result = call(
			'importTokens',
			JSON.stringify( {
				palette: { teal: { $value: '#0b6e4f', $type: 'color' } },
				color: { brand: { primary: { $value: '{palette.teal}' } } },
			} ),
			CATALOG
		);

		expect( result.format ).toBe( 'dtcg' );
		expect( result.tokens ).toEqual( { 'color-brand-primary': '#0b6e4f' } );
	} );

	it( 'rejects Tokens Studio files instead of guessing their mapping', () => {
		const result = call(
			'importTokens',
			JSON.stringify( {
				color: {
					brand: { primary: { value: '#0b6e4f', type: 'color' } },
				},
			} ),
			CATALOG
		);

		expect( result.format ).toBeNull();
		expect( result.errors[ 0 ].message ).toContain( 'Tokens Studio' );
		expect( result.canApply ).toBe( false );
	} );

	it( 'carries proposals in Storybook-safe globals and revalidates them', () => {
		const proposal = {
			'color-brand-primary': '#0b6e4f',
			'font-family-primary': "'Times New Roman', serif",
		};
		const encoded = call( 'encodeProposal', proposal );
		const tampered = call( 'encodeProposal', {
			...proposal,
			'background-color-body': 'red;}body{display:none',
			'not-a-token': '#fff',
		} );

		expect( encoded ).toMatch( /^[A-Za-z0-9_-]+$/ );
		expect( call( 'decodeProposal', encoded ) ).toEqual( proposal );
		expect(
			call( 'checkProposal', call( 'decodeProposal', tampered ), CATALOG )
		).toEqual( {
			tokens: proposal,
			rejected: [ 'background-color-body', 'not-a-token' ],
		} );
	} );
} );

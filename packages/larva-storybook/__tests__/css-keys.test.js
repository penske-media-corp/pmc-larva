const { execFileSync } = require( 'child_process' );
const path = require( 'path' );

const MODULE = path.join( __dirname, '../lib/css-keys.mjs' );

// Keys for [ context, selector ] pairs from one keyer, in order.
function keys( pairs ) {
	const script = `
		import { createKeyer } from ${ JSON.stringify( MODULE ) };
		const key = createKeyer();
		process.stdout.write( JSON.stringify( ${ JSON.stringify(
			pairs
		) }.map( ( [ context, selector ] ) => key( context, selector ) ) ) );
	`;

	return JSON.parse(
		execFileSync( process.execPath, [
			'--input-type=module',
			'-e',
			script,
		] )
	);
}

describe( 'style rule keys', () => {
	// Compiled Sass on the left; Chrome's CSSOM serialization on the right.
	it.each( [
		[
			[ '', '.a-separator-t-1>*:last-child' ],
			[ '', '.a-separator-t-1 > :last-child' ],
		],
		[
			[ '@media all and (max-width: 48rem)', '#cx .wrap' ],
			[ '@media (max-width: 48rem)', '#cx .wrap' ],
		],
		[
			[
				'@media all and (min-width: 48rem)and (max-width: 62.5rem)',
				'.x',
			],
			[ '@media (min-width: 48rem) and (max-width: 62.5rem)', '.x' ],
		],
		[
			[ '', '.lrv-a-icon:before' ],
			[ '', '.lrv-a-icon::before' ],
		],
		[
			[ '', 'a[href^=http]' ],
			[ '', 'a[href^="http"]' ],
		],
	] )(
		'keys %j the same as the browser serialization %j',
		( compiled, browser ) => {
			expect( keys( [ compiled ] ) ).toEqual( keys( [ browser ] ) );
		}
	);

	it( 'keeps repeated selectors and different contexts apart', () => {
		const [ first, second, media ] = keys( [
			[ '', '.a' ],
			[ '', '.a' ],
			[ '@media (min-width: 48rem)', '.a' ],
		] );

		expect( new Set( [ first, second, media ] ).size ).toBe( 3 );
		expect(
			keys( [
				[ '', '.a' ],
				[ '', '.a' ],
			] )
		).toEqual( [ first, second ] );
	} );

	it( 'does not drop a universal selector that stands alone or in an attribute operator', () => {
		expect( keys( [ [ '', '*' ] ] ) ).not.toEqual( keys( [ [ '', '' ] ] ) );
		expect( keys( [ [ '', '[class*=x]' ] ] ) ).not.toEqual(
			keys( [ [ '', '[class=x]' ] ] )
		);
	} );
} );

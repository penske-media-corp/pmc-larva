/**
 * Semantic sidebar titles for theme pattern inventories.
 *
 * Every mapping is explicit and keyed by `source/type/name`, so a story is
 * only placed in a design category after someone has decided it belongs
 * there. Project patterns with the same key in several brands share one
 * story; pages are matched per brand because themes name them differently.
 * Unmapped project patterns go to the Catalog, and Larva patterns and test
 * fixtures to Diagnostics, keyed by their source path.
 */

/** Page compositions from each theme's `__tests__`, merged across brands. */
export const PAGES = {
	Homepage: { variety: 'homepage', sheknows: 'front-page' },
	Article: { variety: 'article', sheknows: 'single' },
	Section: { variety: 'section-front', sheknows: 'archive-section-front' },
};

/** Other `__tests__` entries that are fixtures rather than pages. */
const TEST_FIXTURES = [ 'a-bleed' ];

const FOUNDATIONS = { 'Style guide': [ 'project/__tests__/style-guide' ] };

const CATEGORIES = {
	'Site chrome/Headers': [
		'modules/header',
		'modules/header-main',
		'modules/header-sticky',
		'modules/header-button',
		'modules/header-subscriber-controls',
		'modules/header-subscribe-button',
		'modules/header-vip',
		'modules/header-vip-navbar',
		'modules/main-header-vip',
		'modules/sub-header',
	],
	'Site chrome/Navigation': [
		'modules/main-menu',
		'modules/mega-menu',
		'modules/breadcrumbs',
		'modules/drop-down-menu',
		'modules/trending-menu',
		'modules/video-menu',
		'modules/video-menu-mobile',
		'modules/expandable-search',
		'modules/search-form',
		'modules/region-selector',
		'modules/pagination',
		'objects/o-nav',
		'objects/o-nav-breadcrumblist',
		'objects/o-nav-icon',
		'objects/o-nav-list-item',
		'objects/o-drop-menu',
	],
	'Site chrome/Footers': [
		'modules/footer',
		'modules/footer-menus',
		'modules/footer-simplified',
		'modules/footer-social',
	],
	'Editorial/Story cards': [
		'modules/story',
		'modules/story-video',
		'objects/o-card',
		'objects/o-story',
		'objects/o-tease',
		'objects/o-tease-news',
		'objects/o-top-story',
		'objects/o-grid-story',
		'objects/o-featured-story',
		'objects/o-video-card',
	],
	'Editorial/Collections': [
		'modules/top-stories',
		'modules/top-stories-carousel',
		'modules/latest-news-river',
		'modules/news-river',
		'modules/stories-river',
		'modules/stories-row',
		'modules/stories-slider',
		'modules/story-grid',
		'modules/vertical-stories',
		'modules/newswire',
		'modules/carousel',
		'modules/carousel-grid',
		'modules/carousel-slider',
		'modules/video-carousel',
		'modules/video-grid',
		'modules/trending-stories-widget',
		'modules/most-popular-sidebar',
		'modules/must-read-widget',
		'modules/editors-pick',
		'modules/category-featured-tease-list',
		'objects/o-tease-list',
		'objects/o-tease-news-list',
		'objects/o-video-card-list',
	],
	'Editorial/Article content': [
		'modules/article-header',
		'modules/article-title',
		'modules/article-kicker',
		'modules/article-meta',
		'modules/article-excerpt',
		'modules/article-tags',
		'modules/featured-image',
		'modules/featured-video',
		'modules/featured-gallery',
		'modules/post-content-image',
		'modules/social-share',
		'modules/fact-list',
		'modules/fact-list-item',
		'modules/fact-list-menu',
		'modules/review-meta',
		'modules/live-blog',
	],
	'Editorial/Article content/Key takeaways': [ 'modules/vip-takeaways' ],
	'Editorial/Article content/Author details': [
		'modules/author',
		'modules/author-blurb',
		'modules/author-details',
		'modules/author-details-item',
		'modules/author-social',
		'objects/o-author',
	],
	'Editorial/Article content/Related stories': [
		'modules/article-related-links',
		'modules/related-article',
		'modules/related-articles',
		'modules/injected-related-story',
		'modules/read-next',
		'modules/read-on',
		'objects/o-read-on-item',
	],
	'Engagement/Newsletters': [
		'modules/newsletter',
		'modules/homepage-newsletter',
		'modules/footer-newsletter',
	],
	'Engagement/Subscriptions': [
		'modules/subscribe-brand-content',
		'modules/subscribe-includes',
		'modules/subscribe-landing-page',
		'modules/subscribe-product',
		'modules/print-plus-shop-offer-footer',
		'modules/special-report-lock',
		'objects/o-subscribe-cta',
	],
};

/** Top-level sidebar order; introductory Docs come before pattern examples. */
export const SECTION_ORDER = [
	'Docs',
	'Pages',
	'Site chrome',
	'Editorial',
	'Engagement',
	'Foundations',
	'Catalog',
	'Diagnostics',
];

const PAGE_LABELS = {
	'archive-pmc_top_video': 'Top video archive',
	'archive-sk-baby-name': 'Baby name archive',
	'single-pmc_top_video': 'Top video article',
	'single-sk-baby-name': 'Baby name',
	'taxonomy-sk-baby-names-category': 'Baby name category',
	'taxonomy-vcategory': 'Video category',
	'template-baby-names-browse': 'Baby name browse',
	'template-baby-names-search': 'Baby name search',
	'template-page-has-rail': 'Page with rail',
	'template-page-contact-us': 'Contact us',
	'vip-article': 'VIP article',
	'vip-homepage': 'VIP homepage',
};

const TYPE_LABELS = {
	__tests__: 'Test pages',
	algorithms: 'Algorithms',
	components: 'Components',
	modules: 'Modules',
	objects: 'Objects',
	'one-offs': 'One-offs',
};

const PROJECT_KEYS = new Map(
	Object.entries( CATEGORIES ).flatMap( ( [ category, keys ] ) =>
		keys.map( ( key ) => [ `project/${ key }`, category ] )
	)
);

const FOUNDATION_KEYS = new Map(
	Object.entries( FOUNDATIONS ).flatMap( ( [ label, keys ] ) =>
		keys.map( ( key ) => [ key, label ] )
	)
);

const ACRONYMS = { cta: 'CTA', tv: 'TV', vip: 'VIP', wth: 'WTH' };

/**
 * Human-readable label from a pattern or variant name: `o-tease-news` is
 * "Tease news" and `vip-takeaways` is "VIP takeaways".
 *
 * @param {string} name Pattern or variant name.
 * @return {string} Label.
 */
export function readable( name ) {
	const words = name
		.replace( /^[a-z]-(?=[a-z])/, '' )
		.split( /[-_]+/ )
		.filter( Boolean )
		.map( ( word ) => ACRONYMS[ word ] ?? word )
		.join( ' ' );

	return words ? words[ 0 ].toUpperCase() + words.slice( 1 ) : name;
}

/**
 * Sidebar title (without the component label) and label for one pattern.
 *
 * @param {string} brand  Brand id.
 * @param {string} source `project` or `larva`.
 * @param {string} type   Pattern type directory.
 * @param {string} name   Pattern name.
 * @return {{group: string, label: string, mapping: string}} Placement.
 */
export function placePattern( brand, source, type, name ) {
	const key = `${ source }/${ type }/${ name }`;

	if ( 'larva' === source ) {
		return {
			group: `Diagnostics/Larva patterns/${
				TYPE_LABELS[ type ] ?? type
			}`,
			label: name,
			mapping: 'larva',
		};
	}

	if ( '__tests__' === type ) {
		const page = Object.entries( PAGES ).find(
			( [ , names ] ) => names[ brand ] === name
		);

		if ( page ) {
			return { group: 'Pages', label: page[ 0 ], mapping: 'page' };
		}

		if ( FOUNDATION_KEYS.has( key ) ) {
			return {
				group: 'Foundations',
				label: FOUNDATION_KEYS.get( key ),
				mapping: 'foundation',
			};
		}

		if ( TEST_FIXTURES.includes( name ) ) {
			return {
				group: 'Diagnostics/Test fixtures',
				label: name,
				mapping: 'fixture',
			};
		}

		return {
			group: 'Pages/More pages',
			label: PAGE_LABELS[ name ] ?? readable( name ),
			mapping: 'page',
		};
	}

	if ( PROJECT_KEYS.has( key ) ) {
		return {
			group: PROJECT_KEYS.get( key ),
			label: readable( name ),
			mapping: 'category',
		};
	}

	return {
		group: `Catalog/${ TYPE_LABELS[ type ] ?? type }`,
		label: readable( name ),
		mapping: 'catalog',
	};
}

/**
 * Story name for a fixture variant; `prototype` is the default fixture.
 *
 * @param {string} variant Fixture variant name.
 * @return {string} Story name.
 */
export function variantLabel( variant ) {
	return 'prototype' === variant ? 'Default' : readable( variant );
}

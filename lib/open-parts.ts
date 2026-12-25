// The site opens in steps (owner, 25 Dec 2026): 1 food, history and places, 2 guides, 3 rooms, each when visitors come to the
// one before. A closed part is not named anywhere a visitor looks. Nothing is deleted: /admin still edits guides and the
// Airbnb link. To open a part, build with its variable set to "open". Tests of the guide pages use such a build.
export const GUIDES_OPEN = process.env.NEXT_PUBLIC_GUIDES === 'open'
export const ROOMS_OPEN = process.env.NEXT_PUBLIC_ROOMS === 'open'

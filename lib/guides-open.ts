// The guide pages are hidden from visitors until the guide service opens (owner, 25 Dec 2026). Nothing is deleted: /admin still
// edits guides. To open them again, build with NEXT_PUBLIC_GUIDES=open. Tests of the guide pages use such a build.
export const GUIDES_OPEN = process.env.NEXT_PUBLIC_GUIDES === 'open'

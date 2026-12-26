// The parts of app/ that belong to the POS: staff and account pages. Everything else is the visitor site.
// Each one has components/PosSection.tsx in its layout: scripts/test-pos-routes.mjs fails when a new folder is in no list.
export const POS_ROUTES = ['login', 'signup', 'forgot-password', 'accept-invite', 'onboarding', 'account', 'pos', 'pos-product', 'cafe', 'shop', 'staff', 'queue', 'owner', 'dashboard']

export const isPosPath = (pathname: string) => POS_ROUTES.includes(pathname.split('/')[1])

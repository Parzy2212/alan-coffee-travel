// The one outside link that can be set in /admin. Checked where it is saved and again where it is shown: a shared admin
// password must not be able to send visitors to another site. Returns the address without tracking, or null when it is not Airbnb.
export const airbnbUrl = (text: string): string | null =>
  /^(https:\/\/(?:[a-z-]+\.)?airbnb\.(?:com|co\.th)\/(?:rooms|h|users)\/[\w/-]+)(?:[?#]\S*)?$/.exec(text.trim())?.[1] ?? null

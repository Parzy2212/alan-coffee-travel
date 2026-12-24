// Place photos in storage are over 1 MB each. These have a small copy in public/site/places/ under the same name;
// a photo without one is shown as it is, so changing a photo in /admin needs nothing here.
const SMALL = ['1787231459817-raw_1', '1787231462912-raw_1b', '1787231464046-raw_2', '1787231465482-raw_3']

export function smallPhoto(url: string): string {
  const name = SMALL.find(n => url.endsWith(`/destination-images/sae-pong-lai-waterfall/${n}.jpg`))
  return name ? `/site/places/${name}.webp` : url
}

import { mark, WORD } from '@/components/logo-paths'
import css from '@/components/AppIntro.module.css'

// A small story when the installed app opens (every start) or the website (once a day on a device): night over the valley, the river runs, the sun rises and shows
// the cat that sat there all along, and it opens its eye.
// It lies over a page that is already loading, so nothing waits for it, and a tap ends it.
// Decided before the first paint, or the page would flash first; the phone's own first picture (manifest) cannot move.
const START = `
  (function () {
    try {
      var app = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true || !!window.PosPrinterApp;
      var seen = app ? sessionStorage : localStorage, today = new Date().toDateString();
      if (matchMedia('(prefers-reduced-motion: reduce)').matches || seen.getItem('alan_intro') === today) return;
      seen.setItem('alan_intro', today);
    } catch (e) { return; /* no storage: it would play on every page */ }
    var root = document.documentElement;
    root.setAttribute('data-app-start', '');
    function end(e) { if (e.target.closest && e.target.closest('#app-intro') && (e.type !== 'animationend' || e.target.id === 'app-intro')) root.removeAttribute('data-app-start'); }
    /* a key ends it too; Enter and Space would press a button nobody can see yet */
    function key(e) {
      if (!root.hasAttribute('data-app-start')) return;
      root.removeAttribute('data-app-start');
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); }
    }
    /* true: before React, which swallows a tap that comes while the page is still loading */
    document.addEventListener('animationend', end, true);
    document.addEventListener('click', end, true);
    document.addEventListener('keydown', key, true);
  })();
`

export function AppIntro() {
  return (
    <>
      <script dangerouslySetInnerHTML={{ __html: START }} />
      <div id="app-intro" className={css.intro} aria-hidden="true">
        <svg viewBox="0 0 1000 1270" className={css.logo}>
          <g dangerouslySetInnerHTML={{ __html: mark('#d9b166', '#000') }} />
          <path d={WORD} fill="#d9b166" fillRule="evenodd" transform="translate(-88 187) scale(.6)" className={css.word} />
        </svg>
      </div>
    </>
  )
}

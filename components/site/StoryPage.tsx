'use client'
import Navbar from '@/components/Navbar'
import Footer from '@/components/Footer'
import { useLang } from '@/contexts/LanguageContext'
import { tr } from '@/lib/translations'
import { SOURCES, type Story } from '@/content/stories'
import site from './site.module.css'
import info from './info.module.css'
import s from './story.module.css'

export default function StoryPage({ story }: { story: Story }) {
  const { lang } = useLang()
  const used = [...new Set(story.sections.flatMap(x => x.sources))] // numbered in the order the text needs them
  return (
    <div className={`site ${info.page}`}>
      <Navbar />
      <main className={`${site.wrap} ${info.main}`}>
        <h1>{story.title[lang]}</h1>
        <p className={info.sub}>{story.intro[lang]}</p>
        {lang === 'lo' && story.laoNote && <p className={info.sub}>{story.laoNote}</p>}
        {story.sections.map(x => (
          <section key={x.id} id={x.id} className={`${s.section} ${x.photo ? s.withPhoto : ''}`}>
            {x.photo && (
              <figure className={s.figure}>
                <img className={info.photo} src={x.photo.src} alt={x.photo.alt[lang]} loading="lazy" />
                <figcaption>{tr('story_photo', lang)} <a href={x.photo.url} target="_blank" rel="noopener noreferrer">{x.photo.credit}, {x.photo.licence}</a></figcaption>
              </figure>
            )}
            <div className={s.text}>
              <h2>{x.title[lang]}</h2>
              {x.paragraphs.map((p, i) => <p key={i}>{p[lang]}</p>)}
              {x.list && <ul>{x.list.map((p, i) => <li key={i}>{p[lang]}</li>)}</ul>}
              <p className={s.refs}>
                {tr('story_source', lang)}
                {x.sources.map(id => <a key={id} href={`#source-${id}`} aria-label={`${tr('story_source', lang)} ${used.indexOf(id) + 1}`}>{used.indexOf(id) + 1}</a>)}
              </p>
            </div>
          </section>
        ))}
        <section className={s.section}>
          <h2>{tr('story_sources', lang)}</h2>
          <ol className={s.sources}>
            {used.map(id => (
              <li key={id} id={`source-${id}`}>{SOURCES[id].publisher}: <a href={SOURCES[id].url} target="_blank" rel="noopener noreferrer">{SOURCES[id].title}</a></li>
            ))}
          </ol>
        </section>
      </main>
      <Footer lang={lang} />
    </div>
  )
}

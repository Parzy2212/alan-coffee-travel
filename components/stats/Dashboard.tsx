'use client'
// Visit numbers of one area, or of all together (report.area null). It only shows what it is given, so any admin page can
// use it: /admin's travel tab today, a rooms admin and an overall page later.
import type { ReactNode } from 'react'
import type { ListName, Named, Report, TargetKey, Totals } from './types'
import { DayChart } from './DayChart'
import { NextStep } from './NextStep'
import { reportCsv } from './csv'
import { actionName, change, duration, nameIn, number, pageName, percent, periodName, summary } from './words'
import s from './stats.module.css'

const TILES: { key: keyof Totals; label: string; how: string }[] = [
  { key: 'visitors', label: 'ผู้เข้าชม (ประมาณ)', how: 'นับเครื่องที่ไม่ซ้ำในแต่ละวัน คนเดิมมาสองวันนับสอง' },
  { key: 'views', label: 'หน้าที่เปิดดู', how: 'เปิดหน้าใหม่หนึ่งครั้งนับหนึ่ง' },
  { key: 'contact_visits', label: 'ครั้งที่กดติดต่อ', how: 'เข้ามาแล้วกด WhatsApp โทร Facebook หรือส่งแบบฟอร์ม' },
]

function Bars({ list, title, how, rows }: { list: ListName; title: string; how: string; rows: Named[] | undefined }) {
  if (!rows?.length) return null
  const all = rows.reduce((n, r) => n + r.n, 0), max = Math.max(...rows.map(r => r.n))
  return (
    <section className={s.card}>
      <h2>{title}</h2>
      <span className={s.how}>{how}</span>
      <ul className={s.bars}>
        {rows.map(r => (
          <li key={r.name}>
            <div className={s.line}><span>{nameIn(list, r.name)}</span><b>{number(r.n)} <small>{percent(r.n, all)}</small></b></div>
            <div className={s.track} aria-hidden><i style={{ width: `${r.n / max * 100}%` }} /></div>
            {r.contacted > 0 && <span className={s.how}>ติดต่อ {number(r.contacted)} ครั้ง</span>}
          </li>
        ))}
      </ul>
    </section>
  )
}

function Fold({ title, summary: line, children }: { title: string; summary: string; children: ReactNode }) {
  return (
    <details className={`${s.card} ${s.fold}`}>
      <summary><span><b>{title}</b><span className={s.how}>{line}</span></span></summary>
      {children}
    </details>
  )
}

const SPEED = { LCP: ['เนื้อหาหลักขึ้นจอ', 2500], INP: ['กดแล้วตอบสนอง', 200], CLS: ['หน้ากระตุกเลื่อนเอง', 100], TTFB: ['เซิร์ฟเวอร์เริ่มตอบ', 800] } as const
const speedValue = (label: keyof typeof SPEED, p75: number) => label === 'CLS' ? (p75 / 1000).toFixed(2) : p75 >= 1000 ? `${(p75 / 1000).toFixed(1)} วินาที` : `${p75} มิลลิวินาที`

function Problems({ report }: { report: Report }) {
  const overall = report.speed.filter(x => x.path === null)
  const slow = report.speed.filter(x => x.path !== null && x.p75 > SPEED[x.label][1])
  const lost = report.problems.filter(p => p.label === '404'), errors = report.problems.filter(p => p.label === 'js')
  return (
    <section className={s.card}>
      <h2>ปัญหาที่คนเข้าเว็บเจอ</h2>
      <h3>ลิงก์ที่พาไปหน้าไม่มี (404)</h3>
      {lost.length ? <ul className={s.plain}>{lost.map(p => <li key={p.path}><span>{pageName(p.path)}</span><b>{number(p.n)} ครั้ง</b></li>)}</ul> : <p className={s.how}>ไม่พบในช่วงนี้</p>}
      <h3>โปรแกรมของหน้าเว็บผิดพลาด</h3>
      {errors.length ? <ul className={s.plain}>{errors.map(p => <li key={`${p.path} ${p.target}`}><span>{p.target}<span className={s.how}>{pageName(p.path)}</span></span><b>{number(p.n)} ครั้ง</b></li>)}</ul> : <p className={s.how}>ไม่พบในช่วงนี้</p>}
      <h3>ความเร็ว</h3>
      <span className={s.how}>3 ใน 4 ของการเปิดหน้าเร็วเท่านี้หรือเร็วกว่า วัดจากเครื่องคนเข้าเว็บ (เป็นค่าประมาณ บางเบราว์เซอร์วัดไม่ได้)</span>
      {overall.length ? (
        <ul className={s.plain}>{overall.map(x => (
          <li key={x.label}><span>{SPEED[x.label][0]}<span className={s.how}>วัดได้ {number(x.n)} ครั้ง</span></span><b className={x.p75 > SPEED[x.label][1] ? s.warn : s.good}>{speedValue(x.label, x.p75)} · {x.p75 > SPEED[x.label][1] ? 'ช้า' : 'ดี'}</b></li>
        ))}</ul>
      ) : <p className={s.how}>ยังไม่มีค่าที่วัดได้</p>}
      {slow.length > 0 && <><h3>หน้าที่ช้า</h3><ul className={s.plain}>{slow.map(x => <li key={`${x.label} ${x.path}`}><span>{pageName(x.path!)}<span className={s.how}>{SPEED[x.label][0]}</span></span><b className={s.warn}>{speedValue(x.label, x.p75)}</b></li>)}</ul></>}
    </section>
  )
}

function download(report: Report) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([reportCsv(report)], { type: 'text/csv;charset=utf-8' }))
  link.download = `สถิติเว็บ_${report.area ?? 'ทั้งหมด'}_${report.from}_${report.today}.csv`
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000)
}

export function Dashboard({ report, onTarget }: { report: Report; onTarget?: (key: TargetKey, value: number) => Promise<boolean> }) {
  const t = report.current, f = report.funnel
  const stopped = report.stopped && (
    <p className={`${s.card} ${s.warn}`} role="alert">{report.stopped === 'full' ? 'วันนี้หยุดเก็บแล้ว เพราะที่เก็บสถิติเต็ม พรุ่งนี้ระบบลบวันเก่าสุดแล้วเก็บต่อเอง ถ้าคนไม่ได้เข้าเว็บเยอะผิดปกติ แจ้งคนดูแลเว็บ' : 'วันนี้หยุดเก็บแล้ว เพราะมีข้อมูลเข้ามาเกินเพดานของวัน (อาจมีคนกวน) พรุ่งนี้เก็บต่อเอง'}</p>
  )
  if (!report.collecting_since) return (
    <div className={s.dash}>
      {stopped}
      <section className={s.card}>
        <h2>ยังไม่มีข้อมูล</h2>
        <p>ตัวเลขจะขึ้นเองเมื่อมีคนเปิดหน้าเว็บและอยู่สักครู่หรือแตะหน้าจอ ลองเปิดหน้าเว็บจากมือถือเครื่องอื่น แล้วกลับมากด “โหลดใหม่”</p>
      </section>
      <NextStep step={report.next_step} onTarget={onTarget} />
    </div>
  )
  return (
    <div className={s.dash}>
      {stopped}
      <p className={s.sentence} data-part="sentence">{summary(report)}</p>
      <div className={s.tiles}>
        {TILES.map(x => (
          <section key={x.key} className={s.card} data-part={x.key}>
            <span>{x.label}</span>
            <b className={s.big}>{number(t[x.key])}</b>
            <span className={s.compare}>{change(report, x.key)}</span>
            <span className={s.how}>{x.how}</span>
          </section>
        ))}
      </div>
      <p className={s.how}>เริ่มเก็บ {report.collecting_since} · กลับมาอีก {number(t.returning_visitors)} จาก {number(t.visitors)} คน (เครื่องจำแค่ว่าเคยเข้า) · เข้ามา {number(t.visits)} ครั้ง (เงียบเกิน 30 นาทีนับครั้งใหม่)</p>
      <DayChart days={report.days} />
      <NextStep step={report.next_step} onTarget={onTarget} />
      <div className={s.columns}>
        <Bars list="sources" title="มาจากไหน" how="เว็บที่พามา หรือป้าย utm ในลิงก์ของเรา · นับเป็นครั้งเข้าชม · แอปแชทส่วนใหญ่ไม่บอกที่มา" rows={report.lists.sources} />
        <Bars list="countries" title="ประเทศ" how="ประมาณจากเครือข่ายที่ใช้ คนที่ใช้ VPN จะขึ้นเป็นประเทศอื่น" rows={report.lists.countries} />
        <Bars list="languages" title="ภาษาที่อ่าน" how="ภาษาของหน้าเว็บตอนออก (ค่าเริ่มต้นคืออังกฤษ)" rows={report.lists.languages} />
        <Bars list="devices" title="ใช้อะไรดู" how="ดูจากชื่อเบราว์เซอร์ นับเป็นครั้งเข้าชม" rows={report.lists.devices} />
      </div>
      <section className={s.card}>
        <h2>จากเห็น ถึงติดต่อ</h2>
        <span className={s.how}>นับครั้งเข้าชม · “เปิดแผนที่” คือเปิดหน้าแผนที่ แตะหมุด หรือกดลิงก์แผนที่</span>
        <ul className={s.bars}>
          {([['เข้ามาดูเว็บ', f.visits], ['แล้วเปิดแผนที่', f.map], ['แล้วกดติดต่อ (หลังเปิดแผนที่)', f.contact_after_map]] as const).map(([label, n]) => (
            <li key={label}>
              <div className={s.line}><span>{label}</span><b>{number(n)} <small>{percent(n, f.visits)}</small></b></div>
              <div className={s.track} aria-hidden><i style={{ width: f.visits ? `${n / f.visits * 100}%` : 0 }} /></div>
            </li>
          ))}
        </ul>
        <p className={s.how}>ติดต่อทั้งหมด {number(f.contact)} ครั้ง รวมคนที่ไม่ได้เปิดแผนที่</p>
      </section>
      <section className={s.card} data-part="pages">
        <h2>หน้าที่คนอ่าน</h2>
        <span className={s.how}>เวลาอ่าน = เวลาที่หน้าอยู่บนจอ (โดยประมาณ) เฉลี่ยต่อการเปิดหนึ่งครั้ง · “แล้วติดต่อ” = ครั้งที่ดูหน้านี้แล้วกดติดต่อหลังจากนั้น</span>
        <ol className={s.pages}>
          {report.pages.map(p => (
            <li key={p.name}>
              <div className={s.line}><span>{pageName(p.name)}</span><b>{number(p.n)} ครั้ง</b></div>
              <span className={s.how}>อ่าน {duration(p.seconds)} · เลื่อนถึง {p.scroll === null ? '–' : `${p.scroll}%`} · แล้วติดต่อ {number(p.contacted)}</span>
            </li>
          ))}
        </ol>
      </section>
      <section className={s.card} data-part="actions">
        <h2>สิ่งที่คนกด</h2>
        <span className={s.how}>นับจำนวนครั้งที่กด</span>
        {report.actions.length ? <ul className={s.plain}>{report.actions.map(a => <li key={`${a.kind} ${a.label} ${a.target}`}><span>{actionName(a)}</span><b>{number(a.n)}</b></li>)}</ul> : <p className={s.how}>ยังไม่มีการกดในช่วงนี้</p>}
      </section>
      <Fold title="หน้าแรกที่เข้า เมือง และลิงก์แคมเปญ" summary="คนเริ่มดูจากหน้าไหน อยู่เมืองอะไร">
        <h3>หน้าแรกที่เข้า</h3>
        <ul className={s.plain}>{report.entries.map(e => <li key={e.name}><span>{pageName(e.name)}</span><b>{number(e.n)}</b></li>)}</ul>
        <Bars list="cities" title="เมือง" how="ประมาณจากเครือข่าย มักคลาดเคลื่อน โดยเฉพาะเน็ตมือถือ" rows={report.lists.cities} />
        <Bars list="campaigns" title="ลิงก์ที่ติดป้าย utm" how="ที่มา / ช่องทาง / ชื่อแคมเปญ" rows={report.lists.campaigns} />
      </Fold>
      <Fold title="เครื่องและเน็ตของคนดู" summary="เบราว์เซอร์ ระบบ ขนาดจอ ความเร็วเน็ต">
        <Bars list="browsers" title="เบราว์เซอร์หรือแอป" how="เช่น เปิดจากในแอป Facebook" rows={report.lists.browsers} />
        <Bars list="systems" title="ระบบ" how="ดูจากชื่อเบราว์เซอร์" rows={report.lists.systems} />
        <Bars list="widths" title="ความกว้างจอ" how="จุดบนจอ" rows={report.lists.widths} />
        <Bars list="networks" title="ความเร็วเน็ต" how="เบราว์เซอร์บอกเอง iPhone ไม่บอก" rows={report.lists.networks} />
        <Bars list="browser_languages" title="ภาษาของเครื่อง" how="ภาษาที่ตั้งไว้ในโทรศัพท์หรือคอมพิวเตอร์" rows={report.lists.browser_languages} />
      </Fold>
      <Problems report={report} />
      <section className={s.card}>
        <h2>ที่ไม่ได้นับรวมข้างบน</h2>
        <ul className={s.plain}>
          <li><span>เปิดแล้วออกโดยไม่แตะ ใน 10 วินาที<span className={s.how}>อาจเป็นคนที่ปิดทันที หรือโปรแกรมที่ปลอมเป็นคน</span></span><b>{number(t.silent_visits)} ครั้ง</b></li>
          <li><span>โปรแกรมอัตโนมัติที่บอกตัว<span className={s.how}>เช่น ตัวเก็บข้อมูลของเครื่องค้นหา</span></span><b>{number(t.bot_views)} หน้า</b></li>
        </ul>
        <p className={s.how}>ไม่ได้นับเลย: คนที่ตั้งเบราว์เซอร์ว่า “ห้ามติดตาม” ตัวบล็อกโฆษณาบางตัว คนที่เน็ตหลุดก่อนส่ง และเครื่องที่ปิดการนับ · ตัวเลขทั้งหมดเป็นค่าประมาณ</p>
        <p className={s.how}>ที่เก็บสถิติใช้ไป {percent(report.rows, report.max_rows)} เมื่อเต็มจะลบวันเก่าสุดก่อน</p>
      </section>
      <button type="button" className={s.button} onClick={() => download(report)}>ดาวน์โหลดตัวเลข {periodName(report.period_days)} (CSV)</button>
    </div>
  )
}

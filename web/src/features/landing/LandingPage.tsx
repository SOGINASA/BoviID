import { useEffect } from 'react'
import { useMe } from '@/api/queries'
import { useReveal } from '@/lib/motion'
import { useOverview } from './shared'
import { Nav } from './sections/Nav'
import { Hero } from './sections/Hero'
import { History } from './sections/History'
import { ImportFlow } from './sections/ImportFlow'
import { Roles } from './sections/Roles'
import { HerdQuality } from './sections/HerdQuality'
import { Forecast } from './sections/Forecast'
import { Milk } from './sections/Milk'
import { Verify } from './sections/Verify'
import { Training } from './sections/Training'
import { Closing } from './sections/Closing'
import './landing.css'

/**
 * Public home page (design/homepage-redesign/PLAN.md): explains the product in the order
 * a farm reads it — one animal's history → moving the journals → who does what →
 * the herd and data quality → forecast models → milk safety → QR extract → staff training → pilot.
 * Numbers come only from GET /public/overview; on error the number blocks are hidden.
 */
export default function LandingPage() {
  const me = useMe()
  const overview = useOverview()
  const authed = !!me.data
  const ref = useReveal<HTMLDivElement>()
  const data = overview.data
  const loading = overview.isPending

  useEffect(() => {
    document.title = 'BoviID — цифровой паспорт КРС'
  }, [])

  return (
    <div
      ref={ref}
      className="min-h-screen overflow-x-clip bg-ed-milk text-ed-graphite [scroll-padding-top:88px]"
    >
      <Nav authed={authed} />
      <main>
        <Hero authed={authed} data={data} loading={loading} />
        <History />
        <ImportFlow data={data} />
        <Roles authed={authed} />
        <HerdQuality data={data} />
        <Forecast />
        <Milk data={data} loading={loading} />
        <Verify />
        <Training />
        <Closing authed={authed} data={data} />
      </main>
    </div>
  )
}

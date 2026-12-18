import { Link } from 'react-router-dom';
import { ArrowRight, BookOpen, Bus, HeartHandshake, MapPin, Phone, ShieldCheck, Sparkles } from 'lucide-react';
import ThemeButton from '../components/ThemeButton';
import { SCHOOL } from '../lib/schoolInfo';

const values = ['Godliness', 'Modesty', 'Integrity', 'Self-reliance', 'Commitment', 'Diligence', 'Discipline'];

export default function WelcomePage() {
  return (
    <main className="min-h-screen overflow-hidden bg-surfaceAlt text-ink">
      <header className="relative z-10 mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-4 sm:px-5 md:px-8 md:py-5">
        <Link to="/" className="flex min-w-0 items-center gap-2 sm:gap-3" aria-label="Treasure Corner Schools home">
          <img src="/Treasure Corner Community Crest.svg" alt="" className="h-10 w-auto shrink-0 sm:h-14" />
          <span className="truncate font-serif text-base font-bold leading-tight text-brand-900 sm:text-lg">
            <span className="sm:hidden">Treasure Corner</span><span className="hidden sm:inline">Treasure Corner Schools</span>
          </span>
        </Link>
        <nav className="flex shrink-0 items-center gap-2" aria-label="Main">
          <a href="#our-story" className="hidden rounded-lg px-3 py-2 text-sm font-semibold text-inkMuted hover:text-ink md:inline-block">About us</a>
          <a href="#contact" className="hidden rounded-lg px-3 py-2 text-sm font-semibold text-inkMuted hover:text-ink md:inline-block">Contact</a>
          <ThemeButton />
          <Link to="/login" className="btn-primary px-4 text-sm">Sign in</Link>
        </nav>
      </header>

      <section className="relative mx-auto grid max-w-7xl items-center gap-10 px-4 pb-14 pt-4 sm:px-5 md:grid-cols-2 md:px-8 md:pb-24 md:pt-12">
        <div className="relative z-10">
          <p className="kicker text-brand-700">Creche · Nursery · Primary · College</p>
          <h1 className="mt-4 max-w-2xl font-serif text-[2.1rem] font-bold leading-tight text-brand-900 sm:text-5xl md:text-6xl">Growing bright minds with <span className="text-brand-600">godly character.</span></h1>
          <p className="mt-5 max-w-xl text-base text-inkMuted sm:text-lg">A welcoming school where children are heard, their talents are nurtured, and learning builds confidence, strong values and a love of learning.</p>
          <p className="mt-4 font-semibold text-brand-700">“Model for excellence and godly character.”</p>
          <div className="mt-7 grid gap-3 sm:flex sm:flex-wrap">
            <Link to="/login" className="btn-primary justify-center">Sign in to the portal <ArrowRight className="h-4 w-4" /></Link>
            <a href="#our-story" className="btn-secondary justify-center">About our school</a>
          </div>
          <div className="mt-8 flex flex-wrap gap-3 text-sm text-inkMuted">
            <span className="rounded-full border border-line bg-surface px-3 py-1.5">A home away from home</span>
            <span className="rounded-full border border-line bg-surface px-3 py-1.5">Learning for mind, character and body</span>
          </div>
        </div>
        <div className="relative space-y-3 p-4 md:min-h-[440px] md:space-y-0 md:p-0">
          <div className="absolute inset-0 rounded-[28px] bg-gradient-to-br from-brand-200 via-brand-50 to-ocean-200 dark:from-[#32205c] dark:via-[#1b1332] dark:to-ocean-900 md:inset-4 md:rounded-[36px]" />
          <div className="absolute left-2 top-10 hidden h-24 w-24 rounded-full bg-marigold-200/70 blur-sm md:block" />
          <div className="relative rounded-3xl border border-white/50 bg-white/75 p-4 shadow-xl backdrop-blur-sm dark:bg-[#21183b]/85 md:absolute md:right-3 md:top-8">
            <Sparkles className="mb-2 h-6 w-6 text-marigold-600" />
            <p className="font-serif text-lg font-bold text-brand-900 dark:text-white">Every child has potential.</p>
            <p className="text-sm text-inkMuted md:max-w-[210px]">We help them discover it, develop it and use it well.</p>
          </div>
          <div className="relative grid gap-3 sm:grid-cols-2 md:absolute md:bottom-8 md:left-4 md:right-4">
            <div className="rounded-3xl bg-[#2a1459] p-5 text-white shadow-xl">
              <BookOpen className="mb-3 h-7 w-7 text-[#c9b6ff]" />
              <p className="font-bold">Learning with purpose</p>
              <p className="mt-1 text-sm text-white/75">Thinking, social and emotional, and physical development.</p>
            </div>
            <div className="rounded-3xl bg-white/90 p-5 text-[#2a1459] shadow-xl dark:bg-[#21183b]/90 dark:text-white">
              <HeartHandshake className="mb-3 h-7 w-7 text-ocean-600" />
              <p className="font-bold">Care that listens</p>
              <p className="mt-1 text-sm text-inkMuted">Children’s ideas are heard and considered.</p>
            </div>
          </div>
        </div>
      </section>

      <section id="our-story" className="scroll-mt-4 border-y border-line bg-surface px-4 py-14 sm:px-5 md:px-8 md:py-20">
        <div className="mx-auto grid max-w-7xl gap-10 md:grid-cols-[0.8fr_1.2fr]">
          <div>
            <p className="kicker text-brand-700">Our story</p>
            <h2 className="mt-3 font-serif text-3xl font-bold text-brand-900 md:text-4xl">Small beginnings. A lasting purpose.</h2>
          </div>
          <div className="space-y-5 text-inkMuted">
            <p>In September 2011, the journey began as <strong className="text-ink">Treasured Seeds Childcare</strong>, caring for two babies at No. 29 Ajiboye Street, Alapere, Ketu.</p>
            <p>In September 2015, that vision grew into <strong className="text-ink">Treasure Corner Schools</strong>, welcoming 20 students at No. 22 Oyarinu Street, Alapere. Our purpose remains the same: quality education at an affordable fee in a conducive learning environment.</p>
            <p>Under the leadership of Proprietress Mrs Bola Adeniyi, our management and teaching team work to support each child’s academic, physical, social, spiritual and intellectual growth.</p>
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-4 py-14 sm:px-5 md:px-8 md:py-20">
        <div className="max-w-2xl">
          <p className="kicker text-brand-700">What guides us</p>
          <h2 className="mt-3 font-serif text-3xl font-bold text-brand-900 md:text-4xl">Excellence in learning. Character for life.</h2>
          <p className="mt-3 text-inkMuted">We want every child to discover their strengths, enjoy learning in a safe environment, and grow into a self-reliant leader with godly character. Strong moral values guide our work.</p>
        </div>
        <div className="mt-8 grid grid-cols-2 gap-3 lg:grid-cols-4">
          {values.map((value) => <div key={value} className="rounded-2xl border border-line bg-surface p-3 text-sm font-semibold shadow-sm sm:p-4 sm:text-base"><ShieldCheck className="mb-3 h-5 w-5 text-brand-600" />{value}</div>)}
        </div>
      </section>

      <section className="bg-[#2a1459] px-4 py-14 text-white dark:bg-[#1b1332] sm:px-5 md:px-8">
        <div className="mx-auto grid max-w-7xl gap-8 md:grid-cols-2 md:items-center">
          <div>
            <p className="kicker text-[#c9b6ff]">A supportive environment</p>
            <h2 className="mt-3 font-serif text-3xl font-bold md:text-4xl">A safe place to learn, play and belong.</h2>
            <p className="mt-4 max-w-xl text-white/75">Our school has ventilated classrooms, suitable furniture, a large playground and two air-conditioned school buses. We want every child to feel at home while learning.</p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-2xl border border-white/15 bg-white/10 p-5"><BookOpen className="mb-3 h-6 w-6 text-marigold-200 dark:text-marigold-500" /><p className="font-bold">Learning for the whole child</p><p className="mt-2 text-sm text-white/70">Thinking, social and emotional, and physical growth.</p></div>
            <div className="rounded-2xl border border-white/15 bg-white/10 p-5"><Bus className="mb-3 h-6 w-6 text-ocean-200 dark:text-ocean-500" /><p className="font-bold">Facilities for everyday learning</p><p className="mt-2 text-sm text-white/70">Comfortable classrooms, play space and school transport.</p></div>
          </div>
        </div>
      </section>

      <section className="px-4 py-14 text-center sm:px-5 md:px-8">
        <p className="kicker text-brand-700">Parents · Teachers · School management</p>
        <h2 className="mt-3 font-serif text-3xl font-bold text-brand-900">Your school information, in one place.</h2>
        <p className="mx-auto mt-3 max-w-2xl text-inkMuted">Parents can see their children’s fees, pay into each child’s own account number, and get receipts and report cards. Teachers enter results, and the Head Teacher reviews and approves them.</p>
        <Link to="/login" className="btn-primary mt-6">Open the portal <ArrowRight className="h-4 w-4" /></Link>
      </section>

      <footer id="contact" className="border-t border-line bg-surface px-4 py-10 text-sm text-inkMuted sm:px-5 md:px-8">
        <div className="mx-auto grid max-w-7xl gap-6 sm:grid-cols-3">
          <div>
            <p className="font-serif text-lg font-bold text-brand-900">Treasure Corner Schools</p>
            <p className="mt-1">Model for excellence and godly character.</p>
          </div>
          <div>
            <p className="mb-2 font-semibold text-ink">Visit us</p>
            {SCHOOL.addresses.map((a) => <p key={a} className="flex gap-2"><MapPin className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" aria-hidden />{a}</p>)}
          </div>
          <div>
            <p className="mb-2 font-semibold text-ink">Call or write</p>
            <p className="flex flex-wrap gap-x-3 gap-y-1"><Phone className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" aria-hidden />{SCHOOL.phones.map((ph) => <a key={ph} href={`tel:${ph}`} className="hover:text-ink">{ph}</a>)}</p>
            <p className="mt-1 break-all"><a href={`mailto:${SCHOOL.email}`} className="hover:text-ink">{SCHOOL.email}</a></p>
          </div>
        </div>
      </footer>
    </main>
  );
}

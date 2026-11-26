import React, { useEffect, useState } from 'react';
import { ArrowRight, CheckCircle2, Mail } from 'lucide-react';
import { Link } from '../lib/router';
import { applyPageSeo } from '../lib/seo';
import { TtsListenButton } from '../components/TtsListenButton';
import { OFFICIAL_LOGO_PATH } from '../types/tipstars';

export function HowItWorksPage() {
  useEffect(() => {
    applyPageSeo({
      title: 'How It Works – TIPSTARS',
      description:
        'Learn how creators publish projects, share support links, and connect with supporters on TIPSTARS.',
      path: '/how-it-works',
    });
  }, []);

  const narration =
    'How TIPSTARS works. Builders and independent creators create a clear public profile, publish the projects they are working on, and share a direct support link. Supporters discover creators across categories and locations, follow project updates, and back work they genuinely believe in.';

  return (
    <div className="bg-white py-12 sm:py-16">
      <div className="mx-auto max-w-5xl px-4 sm:px-6">
        <p className="text-sm font-medium text-[#3E8B09]">Platform Guide</p>
        <h1 className="mt-2 font-display text-3xl font-bold tracking-tight text-[#0B1D33] sm:text-4xl">
          How TIPSTARS Works
        </h1>
        <p className="mt-3 max-w-2xl text-base leading-relaxed text-slate-600">
          From publishing a build to sharing your public support link, every step on TIPSTARS is
          designed to stay clear, direct, and transparent.
        </p>

        <div className="mt-6">
          <TtsListenButton
            text={narration}
            label="Listen to guide"
            stylePrompt="Clear, calm, informative guide voice"
          />
        </div>

        <div className="mt-12 grid gap-6 md:grid-cols-2">
          {[
            {
              title: '01. Build Your Creator Profile',
              description:
                'Sign up with your display name, unique @username, biography, category, portfolio links, social links, and optional location.',
            },
            {
              title: '02. Publish Projects & Updates',
              description:
                'Create dedicated project pages with descriptions, visuals, and ongoing milestone updates so visitors understand what you are building.',
            },
            {
              title: '03. Share Your Support Link',
              description:
                'Share your public TIPSTARS URL in documentation, social bios, videos, or release notes so anyone can discover and support your work.',
            },
            {
              title: '04. Transparent Support Visibility',
              description:
                'You control whether public support activity appears on your profile and project pages, keeping privacy and openness balanced.',
            },
          ].map((step) => (
            <div
              key={step.title}
              className="rounded-xl border border-slate-200 bg-slate-50/60 p-6 sm:p-8"
            >
              <h2 className="text-lg font-bold text-[#0B1D33]">{step.title}</h2>
              <p className="mt-2.5 text-sm leading-relaxed text-slate-600">{step.description}</p>
            </div>
          ))}
        </div>

        <div className="mt-12 flex flex-wrap items-center gap-4 rounded-2xl border border-slate-200 bg-slate-50 p-6 sm:p-8">
          <div className="flex-1">
            <h2 className="text-xl font-bold text-[#0B1D33]">Ready to publish your profile?</h2>
            <p className="mt-1 text-sm text-slate-600">
              Claim your handle and share your builds with people who care about meaningful work.
            </p>
          </div>
          <Link
            to="/join"
            className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-[#0B1D33] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#132C4A] whitespace-nowrap shrink-0"
          >
            Start Receiving Tips
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </div>
      </div>
    </div>
  );
}

export function AboutPage() {
  useEffect(() => {
    applyPageSeo({
      title: 'About TIPSTARS – Turning Ideas Into Powerful Digital Solutions',
      description:
        'Learn about the TIPSTARS mission to help remarkable creators and meaningful builds move forward.',
      path: '/about',
    });
  }, []);

  const narration =
    'About TIPSTARS. Great software, open tools, research, and creative builds often begin as independent efforts. TIPSTARS exists to make remarkable builders easier to discover and easier to support directly.';

  return (
    <div className="bg-white py-12 sm:py-16">
      <div className="mx-auto max-w-5xl px-4 sm:px-6">
        <div className="grid gap-10 lg:grid-cols-12 lg:items-center">
          <div className="lg:col-span-7">
            <p className="text-sm font-medium text-[#3E8B09]">About TIPSTARS</p>
            <h1 className="mt-2 font-display text-3xl font-bold tracking-tight text-[#0B1D33] sm:text-4xl">
              Helping Great Ideas Move Forward
            </h1>
            <p className="mt-4 text-base leading-relaxed text-slate-600">
              TIPSTARS connects curious supporters with software developers, hardware makers,
              designers, researchers, and independent media creators around the world.
            </p>
            <p className="mt-4 text-base leading-relaxed text-slate-600">
              We believe meaningful work deserves visibility without noise, inflated metrics, or
              artificial hype. Every creator page and project page highlights real work, honest
              updates, and a direct public path for support.
            </p>
            <div className="mt-6">
              <TtsListenButton
                text={narration}
                label="Listen to our story"
                stylePrompt="Thoughtful, warm editorial narration"
              />
            </div>
          </div>

          <div className="lg:col-span-5">
            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-6">
              <img
                src={OFFICIAL_LOGO_PATH}
                alt="TIPSTARS official brand identity"
                referrerPolicy="no-referrer"
                className="mx-auto max-h-72 w-full rounded-xl bg-white object-contain p-4 border border-slate-200"
              />
            </div>
          </div>
        </div>

        <div className="mt-14 grid gap-6 border-t border-slate-200 pt-12 md:grid-cols-3">
          {[
            {
              title: 'Genuine Discovery',
              body: 'Browse creators by discipline or voluntary location without algorithmic clutter or fabricated rankings.',
            },
            {
              title: 'Honest Representation',
              body: 'Profiles and projects reflect what creators actually publish—never invented statistics or synthetic testimonials.',
            },
            {
              title: 'Shareable by Default',
              body: 'Every creator and project receives a clean, search-indexed URL built for sharing across communities.',
            },
          ].map((pillar) => (
            <div key={pillar.title} className="rounded-xl border border-slate-200 bg-white p-6">
              <h2 className="text-base font-bold text-[#0B1D33]">{pillar.title}</h2>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">{pillar.body}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function SupportPage() {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [topic, setTopic] = useState('Creator Onboarding');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmation, setConfirmation] = useState<string | null>(null);

  useEffect(() => {
    applyPageSeo({
      title: 'Support & Contact – TIPSTARS',
      description: 'Get help with your TIPSTARS creator profile, project pages, or discovery listings.',
      path: '/support',
    });
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setConfirmation(null);
    setSubmitting(true);

    try {
      const res = await fetch('/api/support-inquiry', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, email, topic, message }),
      });
      const json = (await res.json()) as { message?: string; error?: string };
      if (!res.ok) {
        setError(json.error || 'Could not submit inquiry.');
      } else {
        setConfirmation(json.message || 'Your message has been received.');
        setName('');
        setEmail('');
        setMessage('');
      }
    } catch {
      setError('Unable to send inquiry right now.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="bg-white py-12 sm:py-16">
      <div className="mx-auto max-w-3xl px-4 sm:px-6">
        <p className="text-sm font-medium text-[#3E8B09]">Help &amp; Contact</p>
        <h1 className="mt-2 font-display text-3xl font-bold tracking-tight text-[#0B1D33] sm:text-4xl">
          TIPSTARS Support
        </h1>
        <p className="mt-3 text-base text-slate-600">
          Have a question about setting up a creator profile, publishing projects, or reporting an
          issue? Send us a message below.
        </p>

        <form
          onSubmit={handleSubmit}
          className="mt-8 space-y-5 rounded-2xl border border-slate-200 bg-slate-50/70 p-6 sm:p-8"
        >
          {error && (
            <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
              {error}
            </div>
          )}
          {confirmation && (
            <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
              <CheckCircle2 className="h-5 w-5 shrink-0 text-[#3E8B09]" aria-hidden="true" />
              <span>{confirmation}</span>
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="support-name" className="block text-xs font-semibold text-[#0B1D33]">
                Your Name *
              </label>
              <input
                id="support-name"
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-[#0B1D33]"
              />
            </div>
            <div>
              <label htmlFor="support-email" className="block text-xs font-semibold text-[#0B1D33]">
                Email Address *
              </label>
              <input
                id="support-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-[#0B1D33]"
              />
            </div>
          </div>

          <div>
            <label htmlFor="support-topic" className="block text-xs font-semibold text-[#0B1D33]">
              Topic
            </label>
            <select
              id="support-topic"
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-[#0B1D33]"
            >
              <option value="Creator Onboarding">Creator Onboarding</option>
              <option value="Project Discovery">Project Discovery</option>
              <option value="Account & Security">Account &amp; Security</option>
              <option value="Policy & Guidelines">Policy &amp; Guidelines</option>
              <option value="General Inquiry">General Inquiry</option>
            </select>
          </div>

          <div>
            <label htmlFor="support-message" className="block text-xs font-semibold text-[#0B1D33]">
              Message *
            </label>
            <textarea
              id="support-message"
              required
              rows={4}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="How can we help?"
              className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-[#0B1D33]"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-[#0B1D33] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#132C4A] disabled:opacity-60 cursor-pointer"
          >
            <Mail className="h-4 w-4" aria-hidden="true" />
            {submitting ? 'Sending...' : 'Send Support Message'}
          </button>
        </form>
      </div>
    </div>
  );
}

export function LegalPage({ doc }: { doc: 'terms' | 'privacy' | 'guidelines' }) {
  const contentMap = {
    terms: {
      title: 'Terms of Service',
      updated: 'Effective 2026',
      sections: [
        {
          heading: '1. Public Creator Profiles & Content',
          text: 'Creators are responsible for the accuracy, originality, and legality of all biographies, portfolio items, project descriptions, and media published on TIPSTARS.',
        },
        {
          heading: '2. Voluntary Disclosures',
          text: 'Location fields and public support activity feeds are strictly optional. You may update or remove voluntary disclosures at any time.',
        },
        {
          heading: '3. Acceptable Use',
          text: 'Automated scraping, impersonation of other builders, misleading project claims, or abusive behavior is prohibited on the platform.',
        },
      ],
    },
    privacy: {
      title: 'Privacy Policy',
      updated: 'Effective 2026',
      sections: [
        {
          heading: '1. Information You Choose to Publish',
          text: 'Public creator profile details (display name, username, biography, category, portfolio, projects, and voluntary location) are displayed publicly so supporters can discover your work.',
        },
        {
          heading: '2. Private Account Credentials',
          text: 'Email addresses and authentication credentials are used solely for account access and support communications, and are never displayed on public creator pages.',
        },
        {
          heading: '3. Support Activity Preferences',
          text: 'Public support activity is shown only where permitted by the creator and supporter preferences.',
        },
      ],
    },
    guidelines: {
      title: 'Creator Guidelines',
      updated: 'Effective 2026',
      sections: [
        {
          heading: '1. Represent Real Work',
          text: 'Publish builds, research, designs, or creative works that you genuinely create or maintain. Clearly credit collaborators when relevant.',
        },
        {
          heading: '2. Keep Updates Honest',
          text: 'Use project updates to share tangible progress, releases, or challenges rather than promotional spam.',
        },
        {
          heading: '3. Respect the Community',
          text: 'TIPSTARS is built to help constructive ideas move forward. Harassment, deceptive claims, and unauthorized reposts will be removed.',
        },
      ],
    },
  };

  const docData = contentMap[doc];

  useEffect(() => {
    applyPageSeo({
      title: `${docData.title} – TIPSTARS`,
      description: `Read the official TIPSTARS ${docData.title}.`,
      path: `/legal/${doc}`,
    });
  }, [doc, docData.title]);

  return (
    <div className="bg-white py-12 sm:py-16">
      <div className="mx-auto max-w-3xl px-4 sm:px-6">
        <p className="text-xs font-medium text-slate-500">{docData.updated}</p>
        <h1 className="mt-2 font-display text-3xl font-bold tracking-tight text-[#0B1D33] sm:text-4xl">
          {docData.title}
        </h1>

        <div className="mt-8 space-y-8 border-t border-slate-200 pt-8">
          {docData.sections.map((section) => (
            <section key={section.heading}>
              <h2 className="text-lg font-bold text-[#0B1D33]">{section.heading}</h2>
              <p className="mt-2 text-sm leading-relaxed text-slate-600 sm:text-base">
                {section.text}
              </p>
            </section>
          ))}
        </div>

        <div className="mt-10 border-t border-slate-200 pt-6">
          <Link to="/support" className="text-sm font-semibold text-[#3E8B09] hover:underline">
            Questions? Contact TIPSTARS Support
          </Link>
        </div>
      </div>
    </div>
  );
}

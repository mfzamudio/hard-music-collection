import {
  Code2,
  Disc3,
  ExternalLink,
  Globe,
  Mail,
  MessageSquarePlus,
  ShieldCheck,
  User,
} from 'lucide-react';
import { useI18n } from '../i18n';
import {
  APP_VERSION,
  FEEDBACK_EMAIL,
  FEEDBACK_MAILTO_URL,
  GITHUB_ISSUES_URL,
  GITHUB_REPO_URL,
  PUBLISHER_NAME,
  WEBSITE_URL,
} from '../appMeta';

export function AboutPage() {
  const { t } = useI18n();

  return (
    <div className="space-y-4 pb-6">
      <h2 className="text-lg font-bold text-zinc-100">{t('about.title')}</h2>

      {/* App Identity */}
      <section className="rounded-3xl border border-zinc-800/90 bg-zinc-900/60 p-5 text-center space-y-3">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-500/15 text-amber-400 ring-1 ring-amber-500/30">
          <Disc3 className="h-8 w-8" />
        </div>
        <div>
          <h3 className="text-base font-bold text-zinc-100">Hard Music Collection</h3>
          <p className="mt-0.5 font-mono text-xs text-amber-400">v{APP_VERSION}</p>
        </div>
        <p className="mx-auto max-w-md text-xs leading-relaxed text-zinc-400">
          {t('about.description')}
        </p>
      </section>

      {/* Publisher & Links */}
      <section className="rounded-3xl border border-zinc-800/90 bg-zinc-900/60 p-4 space-y-3">
        <div className="flex items-center gap-2 text-sm font-bold text-zinc-100">
          <User className="h-4 w-4 text-amber-400" />
          <span>{t('about.publisherTitle')}</span>
        </div>

        <p className="text-xs text-zinc-400">
          {t('about.publishedBy')}{' '}
          <strong className="text-zinc-100">{PUBLISHER_NAME}</strong>
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <a
            href={WEBSITE_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center justify-between gap-2 rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 py-2.5 text-xs font-semibold text-zinc-200 transition hover:border-amber-500/60 hover:text-amber-300"
          >
            <span className="inline-flex items-center gap-2">
              <Globe className="h-4 w-4 text-sky-400" />
              {t('about.website')}
            </span>
            <span className="inline-flex items-center gap-1 font-mono text-[11px] text-zinc-400">
              mzamudio.com
              <ExternalLink className="h-3 w-3" />
            </span>
          </a>

          <a
            href={GITHUB_REPO_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center justify-between gap-2 rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 py-2.5 text-xs font-semibold text-zinc-200 transition hover:border-amber-500/60 hover:text-amber-300"
          >
            <span className="inline-flex items-center gap-2">
              <Code2 className="h-4 w-4 text-violet-400" />
              {t('about.githubRepo')}
            </span>
            <span className="inline-flex items-center gap-1 font-mono text-[11px] text-zinc-400">
              mfzamudio
              <ExternalLink className="h-3 w-3" />
            </span>
          </a>
        </div>
      </section>

      {/* Feedback & Contact */}
      <section className="rounded-3xl border border-amber-500/30 bg-amber-500/10 p-4 space-y-3">
        <div className="flex items-center gap-2 text-sm font-bold text-amber-200">
          <MessageSquarePlus className="h-4 w-4 text-amber-400" />
          <span>{t('about.feedbackTitle')}</span>
        </div>
        <p className="text-xs text-amber-200/85">{t('about.feedbackDesc')}</p>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <a
            href={GITHUB_ISSUES_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center justify-center gap-2 rounded-xl bg-amber-500 px-3.5 py-2.5 text-xs font-bold text-zinc-950 transition hover:bg-amber-400 active:scale-[0.98]"
          >
            <MessageSquarePlus className="h-4 w-4" />
            {t('about.githubIssues')}
            <ExternalLink className="h-3.5 w-3.5" />
          </a>

          <a
            href={FEEDBACK_MAILTO_URL}
            className="flex items-center justify-center gap-2 rounded-xl border border-amber-400/40 bg-zinc-950/70 px-3.5 py-2.5 text-xs font-semibold text-amber-200 transition hover:bg-zinc-900 active:scale-[0.98]"
          >
            <Mail className="h-4 w-4" />
            {t('about.sendEmail')}
          </a>
        </div>

        <p className="text-center font-mono text-[11px] text-zinc-400 select-all">
          {FEEDBACK_EMAIL}
        </p>
      </section>

      {/* Privacy & Architecture */}
      <section className="rounded-3xl border border-zinc-800/90 bg-zinc-900/60 p-4 space-y-2">
        <div className="flex items-center gap-2 text-sm font-bold text-zinc-100">
          <ShieldCheck className="h-4 w-4 text-emerald-400" />
          <span>{t('about.privacyTitle')}</span>
        </div>
        <p className="text-xs leading-relaxed text-zinc-400">{t('about.privacyDesc')}</p>
      </section>
    </div>
  );
}

import React, { useState } from 'react';
import {
  BookOpen,
  ChevronDown,
  ChevronUp,
  Cloud,
  Coins,
  DollarSign,
  ExternalLink,
  HelpCircle,
  Info,
  KeyRound,
  ScanBarcode,
  Settings,
  ShieldCheck,
} from 'lucide-react';
import { useI18n } from '../i18n';
import { GITHUB_REPO_URL } from '../appMeta';

interface HelpPageProps {
  onGoToSettings: () => void;
  onOpenAbout: () => void;
}

interface AccordionSectionProps {
  id: string;
  title: string;
  badge?: string;
  icon: React.ReactNode;
  open: boolean;
  onToggle: (id: string) => void;
  children: React.ReactNode;
}

function AccordionCard({
  id,
  title,
  badge,
  icon,
  open,
  onToggle,
  children,
}: AccordionSectionProps) {
  return (
    <section className="rounded-3xl border border-zinc-800/90 bg-zinc-900/60 overflow-hidden">
      <button
        type="button"
        onClick={() => onToggle(id)}
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-3 p-4 text-left transition hover:bg-zinc-900/90"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="shrink-0">{icon}</span>
          <span className="text-sm font-bold text-zinc-100 leading-snug">{title}</span>
          {badge && (
            <span className="shrink-0 rounded-full bg-zinc-800 px-2 py-0.5 text-[10px] font-semibold text-zinc-300">
              {badge}
            </span>
          )}
        </div>
        {open ? (
          <ChevronUp className="h-4 w-4 shrink-0 text-zinc-400" />
        ) : (
          <ChevronDown className="h-4 w-4 shrink-0 text-zinc-400" />
        )}
      </button>
      {open && (
        <div className="border-t border-zinc-800/80 px-4 pb-4 pt-3 text-xs text-zinc-300 space-y-2.5 leading-relaxed">
          {children}
        </div>
      )}
    </section>
  );
}

export function HelpPage({ onGoToSettings, onOpenAbout }: HelpPageProps) {
  const { t } = useI18n();
  const [openGuide, setOpenGuide] = useState<string>('discogs');
  const [openFaq, setOpenFaq] = useState<string | null>('faq-low-price');

  const toggleGuide = (id: string) => setOpenGuide((prev) => (prev === id ? '' : id));
  const toggleFaq = (id: string) => setOpenFaq((prev) => (prev === id ? null : id));

  const setupGuideUrl = `${GITHUB_REPO_URL}/blob/main/SETUP_GUIDE.md`;

  const faqs = [
    { id: 'faq-low-price', q: t('help.faq1Q'), a: t('help.faq1A') },
    { id: 'faq-offline', q: t('help.faq2Q'), a: t('help.faq2A') },
    { id: 'faq-privacy', q: t('help.faq3Q'), a: t('help.faq3A') },
    { id: 'faq-pwa-update', q: t('help.faq4Q'), a: t('help.faq4A') },
    { id: 'faq-goldmine', q: t('help.faq5Q'), a: t('help.faq5A') },
  ];

  return (
    <div className="space-y-4 pb-6">
      {/* Hero Banner */}
      <section className="rounded-3xl border border-amber-500/30 bg-amber-500/10 p-4 space-y-3">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-amber-500/20 text-amber-400 ring-1 ring-amber-500/30">
            <HelpCircle className="h-5 w-5" />
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="text-lg font-bold text-zinc-100 leading-tight">{t('help.title')}</h2>
            <p className="mt-1 text-xs text-zinc-300 leading-relaxed">{t('help.subtitle')}</p>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={onGoToSettings}
            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-amber-500 px-3 py-2 text-xs font-bold text-zinc-950 transition hover:bg-amber-400 active:scale-[0.98]"
          >
            <Settings className="h-3.5 w-3.5" />
            {t('help.openSettingsBtn')}
          </button>
          <a
            href={setupGuideUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-950/70 px-3 py-2 text-xs font-semibold text-zinc-200 hover:bg-zinc-900"
          >
            <BookOpen className="h-3.5 w-3.5 text-amber-400" />
            {t('help.fullGuideLink')}
            <ExternalLink className="h-3 w-3" />
          </a>
        </div>
      </section>

      {/* Setup & Tokens Guides */}
      <div className="space-y-2.5">
        <h3 className="px-1 text-xs font-bold uppercase tracking-wider text-zinc-400">
          {t('help.guidesSectionTitle')}
        </h3>

        {/* 1. Quick Start & Scanning */}
        <AccordionCard
          id="quickstart"
          title={t('help.guideQuickTitle')}
          badge={t('help.badgeFree')}
          icon={<ScanBarcode className="h-4 w-4 text-amber-400" />}
          open={openGuide === 'quickstart'}
          onToggle={toggleGuide}
        >
          <ol className="list-decimal space-y-1.5 pl-4">
            <li>{t('help.guideQuickStep1')}</li>
            <li>{t('help.guideQuickStep2')}</li>
            <li>{t('help.guideQuickStep3')}</li>
          </ol>
        </AccordionCard>

        {/* 2. Discogs Token & Seller Settings */}
        <AccordionCard
          id="discogs"
          title={t('help.guideDiscogsTitle')}
          badge="BYOK"
          icon={<DollarSign className="h-4 w-4 text-sky-400" />}
          open={openGuide === 'discogs'}
          onToggle={toggleGuide}
        >
          <ol className="list-decimal space-y-1.5 pl-4">
            <li>{t('help.guideDiscogsStep1')}</li>
            <li>{t('help.guideDiscogsStep2')}</li>
            <li>{t('help.guideDiscogsStep3')}</li>
            <li>{t('help.guideDiscogsStep4')}</li>
          </ol>
          <div className="flex flex-wrap gap-2 pt-1">
            <a
              href="https://www.discogs.com/settings/developers"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 rounded-lg border border-sky-500/35 bg-sky-500/10 px-2.5 py-1.5 text-[11px] font-semibold text-sky-300 hover:bg-sky-500/20"
            >
              {t('settings.discogsGetToken')}
              <ExternalLink className="h-3 w-3" />
            </a>
            <a
              href="https://www.discogs.com/settings/seller"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 rounded-lg border border-amber-500/35 bg-amber-500/10 px-2.5 py-1.5 text-[11px] font-semibold text-amber-300 hover:bg-amber-500/20"
            >
              {t('settings.discogsSellerLink')}
              <ExternalLink className="h-3 w-3" />
            </a>
          </div>
        </AccordionCard>

        {/* 3. Gemini AI Cover & Tracklist Scanner */}
        <AccordionCard
          id="gemini"
          title={t('help.guideGeminiTitle')}
          badge="BYOK"
          icon={<KeyRound className="h-4 w-4 text-amber-400" />}
          open={openGuide === 'gemini'}
          onToggle={toggleGuide}
        >
          <ol className="list-decimal space-y-1.5 pl-4">
            <li>{t('help.guideGeminiStep1')}</li>
            <li>{t('help.guideGeminiStep2')}</li>
            <li>{t('help.guideGeminiStep3')}</li>
          </ol>
          <a
            href="https://aistudio.google.com/apikey"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 rounded-lg border border-amber-500/35 bg-amber-500/10 px-2.5 py-1.5 text-[11px] font-semibold text-amber-300 hover:bg-amber-500/20"
          >
            Google AI Studio
            <ExternalLink className="h-3 w-3" />
          </a>
        </AccordionCard>

        {/* 4. Google Drive Cloud Sync */}
        <AccordionCard
          id="gdrive"
          title={t('help.guideDriveTitle')}
          badge="OAuth"
          icon={<Cloud className="h-4 w-4 text-sky-400" />}
          open={openGuide === 'gdrive'}
          onToggle={toggleGuide}
        >
          <ol className="list-decimal space-y-1.5 pl-4">
            <li>{t('help.guideDriveStep1')}</li>
            <li>{t('help.guideDriveStep2')}</li>
            <li>{t('help.guideDriveStep3')}</li>
            <li>{t('help.guideDriveStep4')}</li>
          </ol>
          <a
            href="https://console.cloud.google.com/"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 rounded-lg border border-sky-500/35 bg-sky-500/10 px-2.5 py-1.5 text-[11px] font-semibold text-sky-300 hover:bg-sky-500/20"
          >
            Google Cloud Console
            <ExternalLink className="h-3 w-3" />
          </a>
        </AccordionCard>

        {/* 5. Multi-Currency & FX */}
        <AccordionCard
          id="currency"
          title={t('help.guideCurrencyTitle')}
          badge="12 FX"
          icon={<Coins className="h-4 w-4 text-emerald-400" />}
          open={openGuide === 'currency'}
          onToggle={toggleGuide}
        >
          <ol className="list-decimal space-y-1.5 pl-4">
            <li>{t('help.guideCurrencyStep1')}</li>
            <li>{t('help.guideCurrencyStep2')}</li>
            <li>{t('help.guideCurrencyStep3')}</li>
          </ol>
        </AccordionCard>
      </div>

      {/* Frequently Asked Questions (FAQ) */}
      <div className="space-y-2.5 pt-1">
        <h3 className="px-1 text-xs font-bold uppercase tracking-wider text-zinc-400">
          {t('help.faqSectionTitle')}
        </h3>

        {faqs.map((faq) => {
          const isOpen = openFaq === faq.id;
          return (
            <section
              key={faq.id}
              className="rounded-2xl border border-zinc-800/90 bg-zinc-900/60 overflow-hidden"
            >
              <button
                type="button"
                onClick={() => toggleFaq(faq.id)}
                aria-expanded={isOpen}
                className="flex w-full items-center justify-between gap-2.5 p-3.5 text-left transition hover:bg-zinc-900/90"
              >
                <span className="text-xs font-bold text-zinc-100 leading-snug">{faq.q}</span>
                {isOpen ? (
                  <ChevronUp className="h-4 w-4 shrink-0 text-amber-400" />
                ) : (
                  <ChevronDown className="h-4 w-4 shrink-0 text-zinc-500" />
                )}
              </button>
              {isOpen && (
                <div className="border-t border-zinc-800/80 px-3.5 pb-3.5 pt-2.5 text-xs text-zinc-300 leading-relaxed">
                  {faq.a}
                </div>
              )}
            </section>
          );
        })}
      </div>

      {/* Privacy Reminder + About Link */}
      <section className="rounded-3xl border border-emerald-500/25 bg-emerald-500/5 p-4 space-y-2.5">
        <div className="flex items-center gap-2 text-xs font-bold text-emerald-300">
          <ShieldCheck className="h-4 w-4 text-emerald-400" />
          <span>{t('about.privacyTitle')}</span>
        </div>
        <p className="text-xs text-zinc-300 leading-relaxed">{t('about.privacyDesc')}</p>
        <button
          type="button"
          onClick={onOpenAbout}
          className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-950/70 px-3 py-2 text-xs font-semibold text-zinc-200 hover:bg-zinc-900"
        >
          <Info className="h-3.5 w-3.5 text-amber-400" />
          {t('nav.about')}
        </button>
      </section>
    </div>
  );
}

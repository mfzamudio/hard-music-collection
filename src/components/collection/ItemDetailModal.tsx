import { useState } from 'react';
import { Disc3, ExternalLink, Pencil, Sparkles, Trash2, X } from 'lucide-react';
import { useI18n } from '../../i18n';
import type { CollectionItem, CollectionItemDraft } from '../../types/collection';
import { buildDiscogsSearchUrl } from '../../services/discogsLink';
import { ItemForm, createEmptyFormValues } from './ItemForm';

interface ItemDetailModalProps {
  item: CollectionItem;
  onClose: () => void;
  onUpdate: (id: string, draft: CollectionItemDraft) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}

export function ItemDetailModal({ item, onClose, onUpdate, onDelete }: ItemDetailModalProps) {
  const { t } = useI18n();
  const [isEditing, setIsEditing] = useState(false);

  const discogsUrl =
    item.discogsUrl ||
    buildDiscogsSearchUrl({
      artist: item.artist,
      title: item.title,
      catalogNumber: item.catalogNumber,
      barcode: item.barcode,
    });

  const handleDelete = async () => {
    if (!window.confirm(t('detail.confirmDelete'))) return;
    await onDelete(item.id);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 p-0 sm:p-4 backdrop-blur-sm">
      <div className="max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-t-3xl sm:rounded-3xl border border-zinc-800 bg-zinc-950 p-5 shadow-2xl">
        {/* Header */}
        <div className="mb-4 flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2.5 py-0.5 text-xs font-semibold uppercase text-amber-300">
                <Disc3 className="h-3.5 w-3.5" />
                {item.format === 'vinyl' ? t('collection.vinyl') : t('collection.cd')}
              </span>
              {item.subFormat && (
                <span className="rounded-full bg-zinc-800 px-2.5 py-0.5 text-xs text-zinc-300">
                  {item.subFormat}
                </span>
              )}
              {item.isTreasure && (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-400/20 px-2.5 py-0.5 text-xs font-semibold text-amber-200">
                  <Sparkles className="h-3 w-3" />
                  {t('collection.treasureBadge')}
                </span>
              )}
            </div>
            <h2 className="mt-2 text-lg font-bold text-zinc-100 leading-snug">{item.title}</h2>
            <p className="text-sm font-medium text-zinc-400">{item.artist}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('detail.close')}
            className="rounded-full bg-zinc-900 p-2 text-zinc-400 hover:text-zinc-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {isEditing ? (
          <ItemForm
            initialValues={createEmptyFormValues({
              artist: item.artist,
              title: item.title,
              format: item.format,
              subFormat: item.subFormat ?? '',
              releaseYear: item.releaseYear ? String(item.releaseYear) : '',
              label: item.label ?? '',
              catalogNumber: item.catalogNumber ?? '',
              barcode: item.barcode ?? '',
              genre: item.genre ?? '',
              coverImageUrl: item.coverImageUrl ?? '',
              mediaCondition: item.mediaCondition ?? '',
              sleeveCondition: item.sleeveCondition ?? '',
              purchasePrice: item.purchasePrice !== undefined ? String(item.purchasePrice) : '',
              estimatedValue: item.estimatedValue !== undefined ? String(item.estimatedValue) : '',
              storeName: item.storeName ?? '',
              isTreasure: Boolean(item.isTreasure),
              notes: item.notes ?? '',
              source: item.source,
            })}
            submitLabel={t('form.saveUpdate')}
            secondaryActionLabel={t('form.cancel')}
            onSecondaryAction={() => setIsEditing(false)}
            expandDetailsByDefault
            onSubmit={async (draft) => {
              await onUpdate(item.id, draft);
              setIsEditing(false);
              onClose();
            }}
          />
        ) : (
          <div className="space-y-4">
            {item.coverImageUrl && (
              <div className="flex justify-center">
                <img
                  src={item.coverImageUrl}
                  alt={`${item.artist} - ${item.title}`}
                  className="h-44 w-44 rounded-2xl border border-zinc-800 object-cover shadow-lg"
                />
              </div>
            )}

            <dl className="grid grid-cols-2 gap-2.5 rounded-2xl border border-zinc-800/80 bg-zinc-900/50 p-3.5 text-xs">
              {item.releaseYear && (
                <div>
                  <dt className="text-zinc-500">{t('form.releaseYear')}</dt>
                  <dd className="font-semibold text-zinc-200">{item.releaseYear}</dd>
                </div>
              )}
              {item.label && (
                <div>
                  <dt className="text-zinc-500">{t('form.label')}</dt>
                  <dd className="font-semibold text-zinc-200">{item.label}</dd>
                </div>
              )}
              {item.catalogNumber && (
                <div>
                  <dt className="text-zinc-500">{t('form.catalogNumber')}</dt>
                  <dd className="font-mono font-semibold text-zinc-200">{item.catalogNumber}</dd>
                </div>
              )}
              {item.barcode && (
                <div>
                  <dt className="text-zinc-500">{t('form.barcode')}</dt>
                  <dd className="font-mono font-semibold text-zinc-200">{item.barcode}</dd>
                </div>
              )}
              {item.mediaCondition && (
                <div>
                  <dt className="text-zinc-500">{t('detail.media')}</dt>
                  <dd className="font-semibold text-amber-300">{item.mediaCondition}</dd>
                </div>
              )}
              {item.sleeveCondition && (
                <div>
                  <dt className="text-zinc-500">{t('detail.sleeve')}</dt>
                  <dd className="font-semibold text-amber-300">{item.sleeveCondition}</dd>
                </div>
              )}
              {item.purchasePrice !== undefined && (
                <div>
                  <dt className="text-zinc-500">{t('detail.paid')}</dt>
                  <dd className="font-semibold text-emerald-300">${item.purchasePrice.toFixed(2)}</dd>
                </div>
              )}
              {item.estimatedValue !== undefined && (
                <div>
                  <dt className="text-zinc-500">{t('detail.estValue')}</dt>
                  <dd className="font-semibold text-sky-300">${item.estimatedValue.toFixed(2)}</dd>
                </div>
              )}
              {item.storeName && (
                <div className="col-span-2">
                  <dt className="text-zinc-500">{t('detail.store')}</dt>
                  <dd className="font-semibold text-zinc-200">{item.storeName}</dd>
                </div>
              )}
              {(item.artistCountry || (item.globalTags && item.globalTags.length > 0)) && (
                <div className="col-span-2">
                  <dt className="text-zinc-500">MusicBrainz</dt>
                  <dd className="mt-1 flex flex-wrap items-center gap-1.5">
                    {item.artistCountry && (
                      <span className="rounded bg-violet-500/20 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-violet-300">
                        {item.artistCountry}
                      </span>
                    )}
                    {item.globalTags?.map((tag) => (
                      <span
                        key={tag}
                        className="rounded-full bg-zinc-800 px-2 py-0.5 text-[11px] text-zinc-300"
                      >
                        {tag}
                      </span>
                    ))}
                  </dd>
                </div>
              )}
              <div className="col-span-2">
                <dt className="text-zinc-500">{t('detail.addedOn')}</dt>
                <dd className="text-zinc-300">{new Date(item.createdAt).toLocaleDateString()}</dd>
              </div>
            </dl>

            {item.notes && (
              <div className="rounded-2xl border border-zinc-800/80 bg-zinc-900/40 p-3.5 text-xs">
                <p className="mb-1 text-zinc-500">{t('form.notes')}</p>
                <p className="whitespace-pre-wrap text-zinc-200">{item.notes}</p>
              </div>
            )}

            <a
              href={discogsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-sky-500/40 bg-sky-500/15 py-2.5 text-sm font-semibold text-sky-300 transition hover:bg-sky-500/25"
            >
              <ExternalLink className="h-4 w-4" />
              {t('form.searchDiscogs')}
            </a>

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setIsEditing(true)}
                className="flex items-center justify-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-900 py-2.5 text-sm font-semibold text-zinc-100 hover:bg-zinc-800"
              >
                <Pencil className="h-4 w-4" />
                {t('detail.edit')}
              </button>
              <button
                type="button"
                onClick={handleDelete}
                className="flex items-center justify-center gap-1.5 rounded-xl border border-rose-500/40 bg-rose-500/10 py-2.5 text-sm font-semibold text-rose-300 hover:bg-rose-500/20"
              >
                <Trash2 className="h-4 w-4" />
                {t('detail.delete')}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

import { useMemo, useState } from 'react';
import { useI18n } from '../i18n';
import type { CollectionItem, CollectionItemDraft } from '../types/collection';
import { findDuplicates } from '../services/duplicateDetector';
import { DuplicateAlertBanner } from '../components/duplicate/DuplicateAlertBanner';
import { ItemForm, createEmptyFormValues, type ItemFormValues } from '../components/collection/ItemForm';

interface AddPageProps {
  items: CollectionItem[];
  onAddItem: (draft: CollectionItemDraft) => Promise<void>;
}

export function AddPage({ items, onAddItem }: AddPageProps) {
  const { t } = useI18n();
  const [formKey, setFormKey] = useState(0);
  const [initialValues, setInitialValues] = useState<ItemFormValues>(() => createEmptyFormValues());
  const [liveValues, setLiveValues] = useState<ItemFormValues>(initialValues);

  const matches = useMemo(
    () =>
      findDuplicates(
        {
          artist: liveValues.artist,
          title: liveValues.title,
          barcode: liveValues.barcode,
          catalogNumber: liveValues.catalogNumber,
          format: liveValues.format,
        },
        items,
      ),
    [liveValues.artist, liveValues.title, liveValues.barcode, liveValues.catalogNumber, liveValues.format, items],
  );

  const hasEnoughInput = Boolean(
    liveValues.barcode.trim() ||
      liveValues.catalogNumber.trim() ||
      (liveValues.artist.trim().length >= 2 && liveValues.title.trim().length >= 2),
  );

  return (
    <div className="space-y-4">
      <DuplicateAlertBanner matches={matches} showClearState={hasEnoughInput} />

      <div className="rounded-3xl border border-zinc-800/90 bg-zinc-900/50 p-4">
        <ItemForm
          key={formKey}
          initialValues={initialValues}
          submitLabel={matches.length > 0 ? t('form.saveCopy') : t('form.saveAdd')}
          isDuplicate={matches.length > 0}
          onChange={setLiveValues}
          onSubmit={async (draft) => {
            await onAddItem(draft);
            const reset = createEmptyFormValues();
            setInitialValues(reset);
            setLiveValues(reset);
            setFormKey((k) => k + 1);
          }}
        />
      </div>
    </div>
  );
}

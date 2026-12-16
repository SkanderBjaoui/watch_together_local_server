import type { MovieMetadata } from '@wt/shared';
import { Input, TextArea } from '@/components/ui/Input';

type Values = { displayName?: string; description?: string | null; releaseYear?: number | null; genre?: string | null };

export function MetadataFields({ values = {} }: { values?: Values }) {
  return (
    <>
      <Input label="Name" name="displayName" defaultValue={values.displayName} maxLength={200} required />
      <div className="grid grid-cols-2 gap-3">
        <Input label="Release year" name="releaseYear" type="number" min={1870} max={2100} defaultValue={values.releaseYear ?? ''} />
        <Input label="Genre" name="genre" maxLength={60} defaultValue={values.genre ?? ''} />
      </div>
      <TextArea label="Description" name="description" maxLength={2000} defaultValue={values.description ?? ''} />
    </>
  );
}

export function readMetadata(form: FormData): MovieMetadata {
  const year = Number(form.get('releaseYear'));
  return {
    displayName: String(form.get('displayName') ?? '').trim(),
    description: String(form.get('description') ?? ''),
    releaseYear: year || undefined,
    genre: String(form.get('genre') ?? ''),
  };
}

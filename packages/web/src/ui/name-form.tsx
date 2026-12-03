import { useId, useState } from 'react';
import { Button } from './button';
import { Field } from './field';
import { errorMessage } from './toast';

const NAME_KEY = 'wg:name';

/** Saisie du pseudo (1–24 caractères après trim), mémorisé pour la prochaine fois. */
export function NameForm(props: { submitLabel: string; onSubmit: (name: string) => Promise<void>; onCancel?: () => void }) {
  const id = useId();
  const [name, setName] = useState(() => {
    try {
      return localStorage.getItem(NAME_KEY) ?? '';
    } catch {
      return ''; // stockage indisponible
    }
  });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const n = name.trim();
    if (n.length < 1 || n.length > 24) return setError('Ton pseudo doit faire entre 1 et 24 caractères.');
    setError(null);
    setBusy(true);
    try {
      try {
        localStorage.setItem(NAME_KEY, n);
      } catch {
        // stockage plein ou interdit : le pseudo ne sera pas mémorisé
      }
      await props.onSubmit(n);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="name-form" onSubmit={submit} noValidate>
      <Field
        id={id}
        label="Ton pseudo"
        value={name}
        autoComplete="nickname"
        autoFocus
        aria-invalid={error !== null}
        onChange={(e) => setName(e.target.value)}
      />
      {error && (
        <p role="alert" className="form-error">
          {error}
        </p>
      )}
      <div className="name-form__actions">
        {props.onCancel && (
          <Button type="button" variant="ghost" onClick={props.onCancel}>
            Annuler
          </Button>
        )}
        <Button type="submit" disabled={busy}>
          {props.submitLabel}
        </Button>
      </div>
    </form>
  );
}

import { useTranslation } from 'react-i18next';
import { useChallengeAddressDraft } from '../../hooks/use-community-settings-draft';
import type { ChallengeExclude } from '../../lib/utils/challenge-settings-utils';

interface ChallengeAuthorsProps {
  id: string;
  exclude: ChallengeExclude;
  fieldClassName: string;
  hintClassName: string;
  inputClassName?: string;
  onChange?: (text: string) => void;
}

const ChallengeAuthors = ({ id, exclude, fieldClassName, hintClassName, inputClassName, onChange }: ChallengeAuthorsProps) => {
  const { t } = useTranslation();
  const { value, setTyped } = useChallengeAddressDraft(exclude);
  // A group matches every condition. Names and public keys are two separate conditions.
  const requiresBoth = Boolean(exclude.names?.length && exclude.publicKeys?.length);
  const hintId = `${id}-hint`;
  return (
    <div className={fieldClassName}>
      {onChange ? <label htmlFor={id}>{t('challenge_authors_label')}</label> : <span>{t('challenge_authors_label')}</span>}
      <div id={hintId} className={hintClassName} aria-live='polite'>
        {requiresBoth ? t('challenge_authors_both') : t('challenge_authors_help')}
      </div>
      {onChange ? (
        <input
          id={id}
          aria-describedby={hintId}
          className={inputClassName}
          type='text'
          value={value}
          placeholder='alice.bso, bob.bso'
          autoCapitalize='off'
          autoCorrect='off'
          spellCheck={false}
          onChange={(event) => {
            setTyped(event.target.value);
            onChange(event.target.value);
          }}
        />
      ) : (
        <span>{value}</span>
      )}
    </div>
  );
};

export default ChallengeAuthors;

import { useId, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import type { DirectoryVotingState } from './directory-voting-state';

interface DirectoryVoteFormClasses {
  form: string;
  label: string;
  input: string;
  button: string;
  buttonText?: string;
}

/** Votes for a community the directory does not list yet, which adds it to the page. */
const DirectoryVoteForm = ({ voting, classes }: { voting: DirectoryVotingState; classes: DirectoryVoteFormClasses }) => {
  const { t } = useTranslation();
  const inputId = useId();
  const [address, setAddress] = useState('');

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (address.trim() && voting.canVote && (await voting.submit(address))) setAddress((current) => (current === address ? '' : current));
  };

  return (
    <form className={classes.form} onSubmit={handleSubmit}>
      <label htmlFor={inputId} className={classes.label}>
        {t('directory_vote_unlisted')}
      </label>
      <input
        id={inputId}
        type='text'
        className={classes.input}
        value={address}
        onChange={(event) => setAddress(event.target.value)}
        placeholder='community.bso'
        autoComplete='off'
        autoCapitalize='off'
        autoCorrect='off'
        spellCheck={false}
      />
      <button type='submit' className={classes.button} disabled={!voting.canVote}>
        <span className={classes.buttonText}>{voting.isFormPending ? '…' : t('upvote')}</span>
      </button>
    </form>
  );
};

export default DirectoryVoteForm;

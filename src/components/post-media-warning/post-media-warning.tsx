import { useTranslation } from 'react-i18next';
import usePublishPostStore from '../../stores/use-publish-post-store';

const PostMediaWarning = ({ className }: { className: string }) => {
  const { t } = useTranslation();
  const warning = usePublishPostStore((state) => state.mediaWarning);
  const setWarning = usePublishPostStore((state) => state.setMediaWarning);
  if (!warning) return null;

  return (
    <div role='alert' className={className}>
      {t(warning.key, { max: warning.max })}{' '}
      <button type='button' aria-label={t('dismiss')} onClick={() => setWarning(undefined)}>
        ×
      </button>
    </div>
  );
};

export default PostMediaWarning;

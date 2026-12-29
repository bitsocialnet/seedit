import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { useDmUnread } from '../../hooks/use-dm-tabs';
import { CommentIcon } from '../modern-icons';

// Fill the classic bar's vertical padding without moving its other links.
const classicHitArea = { paddingBlock: 3 };

// Keep the public reply badge independent. An unopened private request
// gets a direct link without exposing the author or previewing its text.
const DmUnread = ({ className, badge }: { className: string; badge?: string }) => {
  const { t } = useTranslation();
  const { messages, requests } = useDmUnread();
  const count = requests || messages;
  if (!count) return null;
  const title = requests ? t('dm_requests') : t('dm_messages');
  const label = title + ' (' + count + ' ' + t('unread') + ')';
  return (
    <Link to={requests ? '/inbox/requests' : '/inbox/messages'} className={className} style={badge ? undefined : classicHitArea} aria-label={label} title={label}>
      {badge ? (
        <>
          <CommentIcon />
          <span className={badge} aria-hidden='true'>
            {count > 99 ? '99+' : count}
          </span>
        </>
      ) : (
        ' ' + title + ' (' + count + ')'
      )}
    </Link>
  );
};
export default DmUnread;

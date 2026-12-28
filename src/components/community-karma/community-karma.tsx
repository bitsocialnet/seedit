import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import type { UseAccountResult } from '@bitsocial/bitsocial-react-hooks';
import { getShortDisplayAddress } from '../../lib/utils/address-utils';
import { getCommunityPath } from '../../lib/utils/community-route-utils';
import styles from './community-karma.module.css';

/** Local history can differ from the votes verified on a published profile. */
const CommunityKarma = ({ scores }: { scores: UseAccountResult['karmaByCommunity'] }) => {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  if (!scores || !Object.keys(scores).length) return null;

  return (
    <details className={styles.breakdown} onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>{t('local_community_karma')}</summary>
      {open && (
        <table>
          <thead>
            <tr>
              <th scope='col'>{t('communities')}</th>
              <th scope='col'>{t('post_karma')}</th>
              <th scope='col'>{t('comment_karma')}</th>
            </tr>
          </thead>
          <tbody>
            {Object.entries(scores).map(([address, { postScore, replyScore }]) => (
              <tr key={address}>
                <th scope='row'>
                  <Link to={getCommunityPath(address)} title={address}>
                    s/{getShortDisplayAddress(address)}
                  </Link>
                </th>
                <td>{postScore}</td>
                <td>{replyScore}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </details>
  );
};

export default CommunityKarma;

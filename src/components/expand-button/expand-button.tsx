import styles from './expand-button.module.css';
import { CommentMediaInfo } from '../../lib/utils/media-utils';

interface ExpandButtonProps {
  commentMediaInfo?: CommentMediaInfo;
  content?: string;
  crosspost?: boolean;
  expanded: boolean;
  /** A gallery opens like media, even on a comment without a link. */
  hasGallery?: boolean;
  hasThumbnail: boolean;
  link?: string;
  toggleExpanded: () => void;
}

const ExpandButton = ({ commentMediaInfo, content, crosspost = false, expanded, hasGallery = false, hasThumbnail, link, toggleExpanded }: ExpandButtonProps) => {
  let initialButtonType = crosspost
    ? 'crosspostButton'
    : hasThumbnail || hasGallery || commentMediaInfo?.type === 'audio' || commentMediaInfo?.type === 'iframe'
      ? 'playButton'
      : 'textButton';

  if (commentMediaInfo?.type === 'webpage' && content && content.trim().length > 0) {
    initialButtonType = 'textButton';
  }

  const buttonType = expanded ? (crosspost ? 'crosspostExpandedButton' : 'closeButton') : initialButtonType;

  return (
    (crosspost || (content && !link) || link || hasGallery) && (
      <div className={styles.buttonWrapper} onClick={toggleExpanded}>
        <div className={`expando-button ${expanded ? 'expanded' : 'collapsed'} ${crosspost ? 'crosspost' : ''} ${styles.buttonCommon} ${styles[buttonType]}`} />
      </div>
    )
  );
};

export default ExpandButton;
